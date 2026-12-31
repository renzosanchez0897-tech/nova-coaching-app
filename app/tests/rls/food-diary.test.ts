import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ACCOUNT, CLIENT, U, seed } from './fixtures';
import { MIGRATIONS_DIR, asSuperuser, createDatabase, run, superQuery } from './harness';

// Today by the clock, in UTC. The database takes a day from two days back to one day ahead, so a fixed day would go stale.
const TODAY = new Date().toISOString().slice(0, 10);

// The food diary: a client adds foods to meals and sets the water count inside the window; the coach reads; nobody else does.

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
let foodId: string;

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
    '20261125120000_food_diary.sql',
  ];
  for (const file of files) {
    await asSuperuser(db);
    await db.exec(readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8').replace('create extension if not exists pg_cron;', ''));
  }
  await seed(db);
  foodId = (await superQuery<{ id: string }>(db, "select id from public.foods order by name limit 1"))[0].id;
});

afterAll(async () => {
  await db?.close();
});

describe('food diary', () => {
  it('adds a food to a meal for the client, and the day totals count it', async () => {
    const added = await run<{ id: string }>(db, U.client1, 'select public.add_meal_item($1, $2, $3, $4) as id', [TODAY, 'breakfast', foodId, 100]);
    expect(added.error).toBeNull();
    const item = await run<{ meal: string }>(db, U.client1, 'select meal from public.meal_log_items where id = $1', [added.rows[0].id]);
    expect(item.rows).toEqual([{ meal: 'breakfast' }]);
    const totals = await run<{ kcal: string }>(db, U.client1, 'select kcal from public.meal_log_day_totals where log_date = $1', [TODAY]);
    expect(Number(totals.rows[0].kcal)).toBeGreaterThan(0);
  });

  it('refuses an unknown meal, an unknown food, and a day outside the window', async () => {
    expect((await run(db, U.client1, 'select public.add_meal_item($1, $2, $3, $4)', [TODAY, 'brunch', foodId, 100])).error).toContain('invalid_input');
    expect((await run(db, U.client1, 'select public.add_meal_item($1, $2, $3, $4)', [TODAY, 'lunch', '00000000-0000-4000-8000-000000000000', 100])).error).toContain('invalid_input');
    expect((await run(db, U.client1, 'select public.add_meal_item($1, $2, $3, $4)', ['2001-01-01', 'lunch', foodId, 100])).error).toContain('outside_window');
  });

  it('hides one client’s items from another client, and refuses that client removing them', async () => {
    const [{ id }] = (await run<{ id: string }>(db, U.client1, "select id from public.meal_log_items where meal = 'breakfast' limit 1")).rows;
    const other = await run(db, U.client2, 'select 1 from public.meal_log_items where id = $1', [id]);
    expect(other.rows).toHaveLength(0);
    const removeOther = await run(db, U.client2, 'select public.remove_meal_item($1)', [id]);
    expect(removeOther.error).toContain('not_found');
    await asSuperuser(db);
    const [{ n }] = await superQuery<{ n: number }>(db, 'select count(*)::int as n from public.meal_log_items where id = $1', [id]);
    expect(n).toBe(1);
  });

  it('lets the client remove their own item', async () => {
    const [{ id }] = (await run<{ id: string }>(db, U.client1, "select id from public.meal_log_items where meal = 'breakfast' limit 1")).rows;
    expect((await run(db, U.client1, 'select public.remove_meal_item($1)', [id])).error).toBeNull();
    const gone = await run(db, U.client1, 'select 1 from public.meal_log_items where id = $1', [id]);
    expect(gone.rows).toHaveLength(0);
  });

  it('does not let the client write the items directly', async () => {
    const direct = await run(db, U.client1, 'insert into public.meal_log_items (account_id, log_id, food_id, grams) values ($1, $2, $3, 10)', [ACCOUNT.a, CLIENT.c1, foodId]);
    expect(direct.error).not.toBeNull();
  });

  it('sets the water count for the day, refuses more than 30, and shows it to the coach only', async () => {
    expect((await run(db, U.client1, 'select public.set_water_cups($1, $2)', [TODAY, 7])).error).toBeNull();
    expect((await run(db, U.client1, 'select public.set_water_cups($1, $2)', [TODAY, 31])).error).toContain('invalid_input');
    const coach = await run<{ cups: number }>(db, U.coachA, 'select cups from public.water_logs where client_id = $1', [CLIENT.c1]);
    expect(coach.rows).toEqual([{ cups: 7 }]);
    const other = await run(db, U.client2, 'select 1 from public.water_logs where client_id = $1', [CLIENT.c1]);
    expect(other.rows).toHaveLength(0);
  });
});
