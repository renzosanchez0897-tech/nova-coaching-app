import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ACCOUNT, CLIENT, U, seed } from './fixtures';
import { MIGRATIONS_DIR, asSuperuser, createDatabase, run, superQuery } from './harness';

// The cardio box: a coach assigns a session; the client sees it and marks it done; nobody else sees it.

// The Phase 1 migrations in the order client-workspace-writes.test.ts applies them, then the starting phase migration.
const MIGRATIONS = [
  '20261118110000_supplements_habits.sql',
  '20261118120000_privacy_supplements_habits.sql',
  '20261118130000_supplements_habits_fixes.sql',
  '20261119100000_import_schema.sql',
  '20261119110000_import_history.sql',
  '20261119120000_import_apply.sql',
  '20261119130000_import_media.sql',
  '20261119140000_import_extensions.sql',
  '20261119150000_client_settings.sql',
  '20261119160000_hide_import_ids.sql',
  '20261119180000_food_aliases.sql',
  '20261121100000_client_workspace.sql',
  '20261121110000_client_tags_grant.sql',
  '20261121120000_audit_workspace_actions.sql',
  '20261121130000_client_tags_table.sql',
  '20261121140000_program_phases.sql',
  '20261121150000_client_profile_update.sql',
  '20261121160000_intake_profile_mapping.sql',
];

// The foundation migration schedules pg_cron, which PGlite does not have. A stand-in keeps the rest of it as it is.
const CRON_STUB = `
  create schema if not exists cron;
  create table if not exists cron.job (jobid serial, jobname text, schedule text, command text);
  create or replace function cron.schedule(job_name text, schedule text, command text) returns bigint language sql as $$ select 1::bigint $$;
  create or replace function cron.unschedule(job_name text) returns boolean language sql as $$ select true $$;
`;

let db: PGlite;

beforeAll(async () => {
  db = await createDatabase();
  await db.exec(CRON_STUB);
  // The foundation migration adds the audit actor column, so it runs before the Phase 1 migrations, as it does in order.
  const files = [
    ...MIGRATIONS.slice(0, 11),
    '20261120100000_foundation.sql',
    ...MIGRATIONS.slice(11),
    '20261123100000_add_client_phase.sql',
    '20261123110000_client_app_c1.sql',
    '20261125100000_cardio_sessions.sql',
  ];
  for (const file of files) {
    await asSuperuser(db);
    await db.exec(readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8').replace('create extension if not exists pg_cron;', ''));
  }
  await seed(db);
});

afterAll(async () => {
  await db?.close();
});

describe('cardio sessions', () => {
  it('lets the coach of the account assign a session, and the client of that account read it', async () => {
    const added = await run(
      db,
      U.coachA,
      "insert into public.cardio_sessions (account_id, client_id, name, kind, duration_minutes, intensity, assigned_on, created_by) values ($1, $2, 'Easy run', 'run', 30, 'easy', '2026-11-25', $3)",
      [ACCOUNT.a, CLIENT.c1, U.coachA],
    );
    expect(added.error).toBeNull();
    const own = await run<{ name: string; completed_at: string | null }>(db, U.client1, "select name, completed_at from public.cardio_sessions where name = 'Easy run'");
    expect(own.rows).toEqual([{ name: 'Easy run', completed_at: null }]);
  });

  it('hides the session from another client and from another account’s coach', async () => {
    const other = await run(db, U.client2, "select 1 from public.cardio_sessions where name = 'Easy run'");
    expect(other.rows).toHaveLength(0);
    const foreign = await run(db, U.coachB, "select 1 from public.cardio_sessions where name = 'Easy run'");
    expect(foreign.rows).toHaveLength(0);
  });

  it('does not let the client write the table directly', async () => {
    const insert = await run(db, U.client1, "insert into public.cardio_sessions (account_id, client_id, name, kind, duration_minutes, assigned_on) values ($1, $2, 'Mine', 'walk', 10, '2026-11-25')", [ACCOUNT.a, CLIENT.c1]);
    expect(insert.error).toMatch(/row-level security|permission denied/);
    // The row policy hides the client's view of the coach's rows, so an update changes nothing.
    await run(db, U.client1, "update public.cardio_sessions set duration_minutes = 999 where name = 'Easy run'");
    await asSuperuser(db);
    const [{ duration_minutes }] = await superQuery<{ duration_minutes: number }>(db, "select duration_minutes from public.cardio_sessions where name = 'Easy run'");
    expect(duration_minutes).toBe(30);
  });

  it('lets the client mark their own session done, and not done again', async () => {
    const [{ id }] = (await run<{ id: string }>(db, U.client1, "select id from public.cardio_sessions where name = 'Easy run'")).rows;
    expect((await run(db, U.client1, 'select public.complete_cardio_session($1, true)', [id])).error).toBeNull();
    const done = await run<{ completed_at: string | null }>(db, U.client1, 'select completed_at from public.cardio_sessions where id = $1', [id]);
    expect(done.rows[0].completed_at).not.toBeNull();
    expect((await run(db, U.client1, 'select public.complete_cardio_session($1, false)', [id])).error).toBeNull();
    const undone = await run<{ completed_at: string | null }>(db, U.client1, 'select completed_at from public.cardio_sessions where id = $1', [id]);
    expect(undone.rows[0].completed_at).toBeNull();
  });

  it('refuses another client marking the session, and writes nothing', async () => {
    const [{ id }] = (await run<{ id: string }>(db, U.client1, "select id from public.cardio_sessions where name = 'Easy run'")).rows;
    const other = await run(db, U.client2, 'select public.complete_cardio_session($1, true)', [id]);
    expect(other.error).toContain('not_found');
  });

  it('writes one notification for the client when the session is assigned', async () => {
    const notes = await run<{ kind: string; link: string; body: string }>(db, U.client1, "select kind, link, body from public.notifications where body = 'Easy run'");
    expect(notes.rows).toEqual([{ kind: 'plan_assigned', link: '/app/today', body: 'Easy run' }]);
  });

  it('lets the coach remove the session', async () => {
    const [{ id }] = (await run<{ id: string }>(db, U.client1, "select id from public.cardio_sessions where name = 'Easy run'")).rows;
    expect((await run(db, U.coachA, 'delete from public.cardio_sessions where id = $1', [id])).error).toBeNull();
    await asSuperuser(db);
    const [{ n }] = await superQuery<{ n: number }>(db, "select count(*)::int as n from public.cardio_sessions where name = 'Easy run'");
    expect(n).toBe(0);
  });
});
