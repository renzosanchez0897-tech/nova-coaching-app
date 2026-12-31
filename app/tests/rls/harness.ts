import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

// Migrations live one level above the app folder.
export const MIGRATIONS_DIR = path.resolve(process.cwd(), '..', 'supabase', 'migrations');

// Stand-in for Supabase's auth schema: users, the anon and authenticated roles, and auth.uid().
// auth.uid() reads request.jwt.claims, as Supabase does, so a test switches users by setting that claim.
const AUTH_STUB = `
  create role anon nologin;
  create role authenticated nologin;
  create schema auth;
  create table auth.users (
    id uuid primary key,
    email text,
    raw_user_meta_data jsonb not null default '{}'::jsonb
  );
  create function auth.uid() returns uuid
    language sql stable
    as $$ select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid $$;
  -- Open sign-ins. Supabase adds a row at each sign-in and removes it at sign-out.
  create table auth.sessions (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users (id) on delete cascade,
    created_at timestamptz not null default now()
  );
  grant usage on schema auth to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;

  -- Stand-in for Supabase's storage schema (U4). Buckets and objects, RLS on objects, and foldername().
  -- The buckets table has the file size and mime columns that current Supabase versions have.
  create schema storage;
  create table storage.buckets (
    id text primary key,
    name text,
    public boolean,
    file_size_limit bigint,
    allowed_mime_types text[]
  );
  create table storage.objects (
    id uuid primary key default gen_random_uuid(),
    bucket_id text references storage.buckets (id),
    name text,
    owner uuid,
    metadata jsonb,
    created_at timestamptz default now(),
    updated_at timestamptz default now(),
    unique (bucket_id, name)
  );
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[]
    language sql immutable
    as $$ select (string_to_array(name, '/'))[1 : array_length(string_to_array(name, '/'), 1) - 1] $$;
  grant usage on schema storage to anon, authenticated;
  grant select, insert, update, delete on storage.buckets, storage.objects to anon, authenticated;
`;

export function migrationFiles(): string[] {
  return readdirSync(MIGRATIONS_DIR)
    .filter((name) => name.endsWith('.sql'))
    .sort()
    .map((name) => path.join(MIGRATIONS_DIR, name));
}

// The library swap deletes the starter rows that the older test files seed against (47 foods, 30 exercises).
// So by default the database stops before it, and those files see the library as it was. library-import.test.ts
// runs the swap itself. When the swap is approved for the hosted project, change this default and update the
// older files to match.
export const LIBRARY_SWAP = '20261118100000_food_exercise_library.sql';

export async function createDatabase(options: { stopBefore?: string } = {}): Promise<PGlite> {
  const stopBefore = options.stopBefore ?? LIBRARY_SWAP;
  // pgcrypto is needed for the salted bcrypt join codes. Supabase ships it too.
  const db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(AUTH_STUB);
  for (const file of migrationFiles()) {
    if (path.basename(file) >= stopBefore) break;
    await db.exec(readFileSync(file, 'utf8'));
  }
  return db;
}

// The foundation migration schedules run_due_jobs with pg_cron, which PGlite does not have. A stand-in cron schema
// keeps the schedule calls working, so the rest of the migration (its tables and functions) runs as it does on Supabase.
const CRON_STAND_IN = `
  create schema if not exists cron;
  create table if not exists cron.job (jobid bigint, jobname text, schedule text, command text);
  create or replace function cron.schedule(job text, schedule text, command text) returns bigint
    language sql as $$ select 1::bigint $$;
  create or replace function cron.unschedule(job text) returns boolean
    language sql as $$ select true $$;
`;

// For tests of features built after the library swap. Applies every migration after the swap, in order, without the
// swap itself, so the starter rows the older files seed against stay in place. `stopBefore` leaves out a migration and
// every one after it, for a file written for the schema as it was before that migration.
export async function createDatabaseWithLatest(options: { stopBefore?: string } = {}): Promise<PGlite> {
  const db = await createDatabase();
  for (const file of migrationFiles()) {
    const name = path.basename(file);
    if (name <= LIBRARY_SWAP) continue;
    if (options.stopBefore !== undefined && name >= options.stopBefore) break;
    let sql = readFileSync(file, 'utf8');
    if (name === '20261120100000_foundation.sql') {
      await db.exec(CRON_STAND_IN);
      sql = sql.replace(/create extension if not exists pg_cron;/g, '');
    }
    await db.exec(sql);
  }
  return db;
}

// Runs as the given role. Pass a user id for an authenticated user, or null for anon.
export async function asUser(db: PGlite, userId: string | null): Promise<void> {
  await db.exec('reset role');
  const claims = userId ? { sub: userId, role: 'authenticated' } : { role: 'anon' };
  await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify(claims)]);
  await db.exec(userId ? 'set role authenticated' : 'set role anon');
}

// Back to the superuser that owns the schema. Used for fixtures and for checks that bypass RLS.
export async function asSuperuser(db: PGlite): Promise<void> {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claims', '', false)");
}

// Runs a statement as the superuser (bypasses RLS).
export async function superQuery<T = Record<string, unknown>>(db: PGlite, sql: string, params: unknown[] = []): Promise<T[]> {
  await asSuperuser(db);
  const result = await db.query<T>(sql, params);
  return result.rows;
}

export type RunResult<T> = { rows: T[]; affected: number; error: string | null };

// Runs a statement as a user. A denied statement comes back with error set (or affected 0 for silent RLS filtering).
export async function run<T = Record<string, unknown>>(
  db: PGlite,
  userId: string | null,
  sql: string,
  params: unknown[] = [],
): Promise<RunResult<T>> {
  await asUser(db, userId);
  try {
    const result = await db.query<T>(sql, params);
    return { rows: result.rows, affected: result.affectedRows ?? result.rows.length, error: null };
  } catch (error) {
    const err = error as { message?: string; code?: string };
    return { rows: [], affected: 0, error: `${err.message ?? String(error)}${err.code ? ` [${err.code}]` : ''}` };
  } finally {
    await asSuperuser(db);
  }
}

// Fixed, valid UUIDs for readable fixtures. The tag picks the kind of row.
export function id(tag: string, n: number): string {
  return `00000000-0000-4000-8000-${tag}${n.toString(16).padStart(11, '0')}`;
}
