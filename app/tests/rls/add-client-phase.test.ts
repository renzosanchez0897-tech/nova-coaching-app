import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { ACCOUNT, ADULT_BIRTH_DATE, U, seed } from './fixtures';
import { MIGRATIONS_DIR, asSuperuser, createDatabase, run, superQuery } from './harness';

// A starting phase on add_client: optional, the same account only, and one history row when it is set.

// The Phase 1 migrations, in the order client-workspace-writes.test.ts applies them, then the starting phase migration.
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
let startA: string;
let buildA: string;
let startB: string;

const phaseId = async (account: string, name: string) =>
  (await superQuery<{ id: string }>(db, 'select id from public.phases where account_id = $1 and name = $2', [account, name]))[0].id;

beforeAll(async () => {
  db = await createDatabase();
  await db.exec(CRON_STUB);
  // The foundation migration adds the audit actor column, so it runs before the Phase 1 migrations, as it does in order.
  const files = [...MIGRATIONS.slice(0, 11), '20261120100000_foundation.sql', ...MIGRATIONS.slice(11), '20261123100000_add_client_phase.sql'];
  for (const file of files) {
    await asSuperuser(db);
    await db.exec(readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8').replace('create extension if not exists pg_cron;', ''));
  }
  await seed(db);
  startA = await phaseId(ACCOUNT.a, 'Start');
  buildA = await phaseId(ACCOUNT.a, 'Build');
  startB = await phaseId(ACCOUNT.b, 'Start');
});

afterAll(async () => {
  await db?.close();
});

describe('add_client with a starting phase', () => {
  it('adds a client with no phase when the phase is left out, and writes no history row', async () => {
    const made = await run<{ id: string }>(db, U.coachA, 'select public.add_client($1, $2, null, $3, $4) as id', [ACCOUNT.a, 'No Phase Yet', 'NPHS2345', ADULT_BIRTH_DATE]);
    expect(made.error).toBeNull();
    await asSuperuser(db);
    const [client] = await superQuery<{ program_phase_id: string | null }>(db, 'select program_phase_id from public.clients where id = $1', [made.rows[0].id]);
    expect(client.program_phase_id).toBeNull();
    const [{ n }] = await superQuery<{ n: number }>(db, 'select count(*)::int as n from public.phase_history where client_id = $1', [made.rows[0].id]);
    expect(n).toBe(0);
  });

  it('adds a client in the chosen phase, and writes one history row from no phase to that phase', async () => {
    const made = await run<{ id: string }>(db, U.coachA, 'select public.add_client($1, $2, null, $3, $4, $5) as id', [ACCOUNT.a, 'Starts In Build', 'BLDH2345', ADULT_BIRTH_DATE, buildA]);
    expect(made.error).toBeNull();
    await asSuperuser(db);
    const [client] = await superQuery<{ program_phase_id: string | null }>(db, 'select program_phase_id from public.clients where id = $1', [made.rows[0].id]);
    expect(client.program_phase_id).toBe(buildA);
    const history = await superQuery<{ from_phase_id: string | null; to_phase_id: string | null; account_id: string }>(
      db,
      'select from_phase_id, to_phase_id, account_id from public.phase_history where client_id = $1',
      [made.rows[0].id],
    );
    expect(history).toEqual([{ from_phase_id: null, to_phase_id: buildA, account_id: ACCOUNT.a }]);
  });

  it('treats a phase id of null the same as leaving it out', async () => {
    const made = await run<{ id: string }>(db, U.coachA, 'select public.add_client($1, $2, null, $3, $4, null) as id', [ACCOUNT.a, 'Null Phase', 'NULLPH23', ADULT_BIRTH_DATE]);
    expect(made.error).toBeNull();
    await asSuperuser(db);
    const [client] = await superQuery<{ program_phase_id: string | null }>(db, 'select program_phase_id from public.clients where id = $1', [made.rows[0].id]);
    expect(client.program_phase_id).toBeNull();
  });

  it('refuses a phase from another account, and adds no client', async () => {
    await asSuperuser(db);
    const before = await superQuery<{ n: number }>(db, "select count(*)::int as n from public.clients where name = 'Foreign Phase'");
    const result = await run(db, U.coachA, 'select public.add_client($1, $2, null, $3, $4, $5)', [ACCOUNT.a, 'Foreign Phase', 'FRGNB234', ADULT_BIRTH_DATE, startB]);
    expect(result.error).toContain('invalid_input');
    await asSuperuser(db);
    const after = await superQuery<{ n: number }>(db, "select count(*)::int as n from public.clients where name = 'Foreign Phase'");
    expect(after[0].n).toBe(before[0].n);
  });

  it('refuses a coach of another account, and adds nothing', async () => {
    const result = await run(db, U.coachB, 'select public.add_client($1, $2, null, $3, $4, $5)', [ACCOUNT.a, 'Not Mine', 'NTMNX234', ADULT_BIRTH_DATE, startA]);
    expect(result.error).toContain('not_allowed');
  });

  it('still refuses a client under 18, even with a phase chosen', async () => {
    const result = await run(db, U.coachA, 'select public.add_client($1, $2, null, $3, $4, $5)', [ACCOUNT.a, 'Too Young Phase', 'YNGPH234', '2016-01-01', startA]);
    expect(result.error).toContain('client_under_18');
  });
});
