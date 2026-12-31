import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { createDatabase, run, superQuery } from './harness';
import { ACCOUNT, CLIENT, U, seed } from './fixtures';

// Hardening pass (20261116100000_hardening.sql). Each denied case sits next to an allowed case.

let db: PGlite;

beforeAll(async () => {
  db = await createDatabase();
  await seed(db);
});

afterAll(async () => {
  await db?.close();
});

const HELPERS = [
  'public.is_coach_of(uuid)',
  'public.is_owner_of(uuid)',
  'public.my_client_id()',
  'public.my_client_account_id()',
  'public.can_access_conversation(uuid)',
  'public.account_id_from_path(text)',
  'public.hash_secret(text)',
];

describe('S13: anon cannot execute the private helper functions', () => {
  it('anon is refused a helper with permission denied (denied), while a signed-in coach gets the answer (allowed)', async () => {
    const anon = await run(db, null, 'select public.is_coach_of($1) as ok', [ACCOUNT.a]);
    expect(anon.error).toContain('permission denied for function is_coach_of');
    const anonClient = await run(db, null, 'select public.my_client_id() as id');
    expect(anonClient.error).toContain('permission denied for function my_client_id');
    const coach = await run<{ ok: boolean }>(db, U.coachA, 'select public.is_coach_of($1) as ok', [ACCOUNT.a]);
    expect(coach.error).toBeNull();
    expect(coach.rows[0].ok).toBe(true);
  });

  it('the privilege table agrees: anon has no EXECUTE on any helper, and authenticated keeps it', async () => {
    for (const fn of HELPERS) {
      const rows = await superQuery<{ anon: boolean; authenticated: boolean }>(
        db,
        `select has_function_privilege('anon', $1, 'EXECUTE') as anon,
                has_function_privilege('authenticated', $1, 'EXECUTE') as authenticated`,
        [fn],
      );
      expect(rows[0], fn).toEqual({ anon: false, authenticated: true });
    }
  });

  it('a signed-in client still resolves its own client id through the helper (allowed); anon gets nothing (denied)', async () => {
    const own = await run<{ id: string }>(db, U.client1, 'select public.my_client_id() as id');
    expect(own.rows[0].id).toBe(CLIENT.c1);
    const anon = await run(db, null, 'select public.my_client_account_id() as id');
    expect(anon.error).toContain('permission denied');
  });
});

describe('S12: every SECURITY DEFINER function in public has an explicit empty search_path', () => {
  it('lists the definer functions and their search_path settings; none is left unset', async () => {
    const rows = await superQuery<{ name: string; config: string[] | null }>(
      db,
      `select p.proname as name, p.proconfig as config
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.prosecdef
       order by p.proname`,
    );
    expect(rows.length).toBeGreaterThan(0);
    const unset = rows.filter((row) => !(row.config ?? []).some((entry) => /^search_path=("")?$/.test(entry))).map((row) => row.name);
    expect(unset).toEqual([]);
  });

  it('the messaging, forms, documents and privacy functions are among them, with the empty path', async () => {
    const named = ['assign_form', 'submit_form', 'share_document', 'unshare_document', 'send_message', 'accept_consent', 'export_client', 'delete_client'];
    const rows = await superQuery<{ name: string; config: string[] | null }>(
      db,
      `select p.proname as name, p.proconfig as config from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.prosecdef and p.proname = any($1::text[])`,
      [named],
    );
    expect(rows.map((row) => row.name).sort()).toEqual([...named].sort());
    for (const row of rows) {
      expect(row.config ?? [], row.name).toContain('search_path=""');
    }
  });
});

describe('the trigger functions still fire after the revoke', () => {
  it('the starter-name guard still runs: a coach cannot add an exercise that reuses a starter name (denied); a new name is allowed', async () => {
    const starter = await superQuery<{ name: string }>(db, 'select name from public.exercises where account_id is null limit 1');
    const reuse = await run(
      db,
      U.coachA,
      'insert into public.exercises (account_id, name, muscle_group, created_by) values ($1, $2, $3, $4)',
      [ACCOUNT.a, starter[0].name, 'Arms', U.coachA],
    );
    expect(reuse.error).not.toBeNull();
    const fresh = await run(
      db,
      U.coachA,
      'insert into public.exercises (account_id, name, muscle_group, created_by) values ($1, $2, $3, $4)',
      [ACCOUNT.a, 'Hardening check curl', 'Arms', U.coachA],
    );
    expect(fresh.error).toBeNull();
  });
});
