import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ACCOUNT, CLIENT, U, seed } from './fixtures';
import { MIGRATIONS_DIR, asSuperuser, createDatabase, run, superQuery } from './harness';

// Today by the clock, in UTC. The database takes a day from two days back to one day ahead, so a fixed day would go stale.
const TODAY = new Date().toISOString().slice(0, 10);

// The daily log: a client saves one day (or replaces it) inside the window; the coach reads it; nobody else does.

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
  const files = [
    ...MIGRATIONS.slice(0, 11),
    '20261120100000_foundation.sql',
    ...MIGRATIONS.slice(11),
    '20261123100000_add_client_phase.sql',
    '20261123110000_client_app_c1.sql',
    '20261125100000_cardio_sessions.sql',
    '20261125110000_daily_log.sql',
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

const save = (client: string, date: string, weightKg: number | null, energy: number | null, notes: string | null = null) =>
  run(db, client, 'select public.save_daily_log($1, $2, $3, $4, $5, $6)', [date, weightKg, 7.5, energy, 6, notes]);

describe('daily log', () => {
  it('saves a day for the signed-in client, and the coach of the account can read it', async () => {
    const saved = await save(U.client1, TODAY, 80, 7, 'Good day');
    expect(saved.error).toBeNull();
    const own = await run<{ weight_kg: string; energy: number; notes: string }>(db, U.client1, 'select weight_kg, energy, notes from public.daily_logs where log_date = $1', [TODAY]);
    expect(Number(own.rows[0].weight_kg)).toBe(80);
    expect(own.rows[0]).toMatchObject({ energy: 7, notes: 'Good day' });
    const coach = await run(db, U.coachA, 'select 1 from public.daily_logs where client_id = $1 and log_date = $2', [CLIENT.c1, TODAY]);
    expect(coach.rows).toHaveLength(1);
  });

  it('replaces the same day instead of adding a second row', async () => {
    await save(U.client1, TODAY, 79.5, 8, null);
    await asSuperuser(db);
    const [{ n }] = await superQuery<{ n: number }>(db, 'select count(*)::int as n from public.daily_logs where client_id = $1 and log_date = $2', [CLIENT.c1, TODAY]);
    expect(n).toBe(1);
    const [row] = await superQuery<{ energy: number; notes: string | null }>(db, 'select energy, notes from public.daily_logs where client_id = $1 and log_date = $2', [CLIENT.c1, TODAY]);
    expect(row).toEqual({ energy: 8, notes: null });
  });

  it('refuses a day more than a day ahead, and a day more than two days back', async () => {
    const ahead = await save(U.client1, '2999-01-01', null, null);
    expect(ahead.error).toContain('outside_window');
    const back = await save(U.client1, '2001-01-01', null, null);
    expect(back.error).toContain('outside_window');
  });

  it('refuses an energy score outside 1 to 10', async () => {
    const result = await save(U.client1, TODAY, null, 11);
    expect(result.error).toMatch(/check|violat/i);
  });

  it('hides one client’s days from another client and from another account’s coach', async () => {
    const other = await run(db, U.client2, 'select 1 from public.daily_logs where client_id = $1', [CLIENT.c1]);
    expect(other.rows).toHaveLength(0);
    const foreign = await run(db, U.coachB, 'select 1 from public.daily_logs where client_id = $1', [CLIENT.c1]);
    expect(foreign.rows).toHaveLength(0);
  });

  it('does not let the client write the table directly', async () => {
    const direct = await run(db, U.client1, "insert into public.daily_logs (account_id, client_id, log_date, energy) values ($1, $2, '2026-11-20', 3)", [ACCOUNT.a, CLIENT.c1]);
    expect(direct.error).toContain('permission denied');
  });
});
