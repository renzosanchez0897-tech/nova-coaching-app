import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { buildImportPlan } from '@/lib/import/plan';
import { applyImportPlan } from '@/lib/import/apply';
import { readZip } from '@/lib/import/zip';
import { ACCOUNT, CLIENT, U, seed } from './fixtures';
import { MIGRATIONS_DIR, asSuperuser, createDatabase, run, superQuery } from './harness';
import { pgReader, pgRpc } from '../import/adapters';
import { writeZip } from '../import/zip-writer';

// The import extensions (20261119140000_import_extensions.sql), on PGlite: what a linked client can read and write in the
// imported tables, what the database refuses, what the apply refuses, and that the sample imports cleanly and twice.
// Invented fixtures only.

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
];
const TODAY = '2026-11-19';
const SAMPLE = path.resolve(process.cwd(), 'public', 'templates', 'import-sample.zip');

// The imported tables a linked client may read (its own rows only).
const READ_TABLES = [
  'body_metrics', 'imported_submissions', 'imported_submission_answers', 'programs', 'program_weeks', 'program_days',
  'program_day_exercises', 'meal_plans', 'meal_plan_meals', 'meal_plan_items', 'nutrition_targets', 'workout_logs',
  'imported_habit_answers', 'supplement_assignments',
];

let db: PGlite;
const fx: Record<string, string> = {};

async function one(sql: string, params: unknown[] = []): Promise<string> {
  return (await superQuery<{ id: string }>(db, sql, params))[0].id;
}

const count = async (sql: string, params: unknown[] = []): Promise<number> =>
  (await superQuery<{ n: number }>(db, sql, params))[0].n;

beforeAll(async () => {
  db = await createDatabase();
  for (const file of MIGRATIONS) {
    await asSuperuser(db);
    await db.exec(readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8'));
  }
  await seed(db);

  // One row of each imported table for each of the two clients of account A (written as the database owner).
  fx.batch = await one(
    `insert into public.import_batches (account_id, created_by, source, status, applied_at) values ($1, $2, 'ext-fixture', 'applied', now()) returning id`,
    [ACCOUNT.a, U.ownerA],
  );
  fx.supplement = await one(
    `insert into public.supplements (account_id, name, created_by) values ($1, 'Fixture supplement', $2) returning id`,
    [ACCOUNT.a, U.ownerA],
  );
  // A second library row with no assignment yet, so a client's write is not caught by the overlap check first.
  fx.supplement2 = await one(
    `insert into public.supplements (account_id, name, created_by) values ($1, 'Second fixture supplement', $2) returning id`,
    [ACCOUNT.a, U.ownerA],
  );
  for (const [key, client] of [['c1', CLIENT.c1], ['c2', CLIENT.c2]] as const) {
    fx[`body_metrics_${key}`] = await one(
      `insert into public.body_metrics (account_id, client_id, metric, measured_on, original_value, original_unit, canonical_value)
       values ($1, $2, 'weight', '2026-09-07', 70, 'kg', 70) returning id`,
      [ACCOUNT.a, client],
    );
    fx[`imported_submissions_${key}`] = await one(
      `insert into public.imported_submissions (account_id, client_id, kind, form_title, submitted_on)
       values ($1, $2, 'check_in', 'Weekly check-in', '2026-09-07') returning id`,
      [ACCOUNT.a, client],
    );
    fx[`imported_submission_answers_${key}`] = await one(
      `insert into public.imported_submission_answers (account_id, submission_id, position, question_text)
       values ($1, $2, 0, 'Fixture question') returning id`,
      [ACCOUNT.a, fx[`imported_submissions_${key}`]],
    );
    fx[`programs_${key}`] = await one(
      `insert into public.programs (account_id, client_id, name, starts_on) values ($1, $2, 'Fixture block', '2026-09-07') returning id`,
      [ACCOUNT.a, client],
    );
    fx[`program_weeks_${key}`] = await one(
      `insert into public.program_weeks (account_id, program_id, week_number) values ($1, $2, 1) returning id`,
      [ACCOUNT.a, fx[`programs_${key}`]],
    );
    fx[`program_days_${key}`] = await one(
      `insert into public.program_days (account_id, program_id, week_id, day_number) values ($1, $2, $3, 1) returning id`,
      [ACCOUNT.a, fx[`programs_${key}`], fx[`program_weeks_${key}`]],
    );
    fx[`program_day_exercises_${key}`] = await one(
      `insert into public.program_day_exercises (account_id, program_id, day_id, position, exercise_name, sets)
       values ($1, $2, $3, 0, 'Fixture lift', 3) returning id`,
      [ACCOUNT.a, fx[`programs_${key}`], fx[`program_days_${key}`]],
    );
    fx[`meal_plans_${key}`] = await one(
      `insert into public.meal_plans (account_id, client_id, name, starts_on) values ($1, $2, 'Fixture plan', '2026-09-07') returning id`,
      [ACCOUNT.a, client],
    );
    fx[`meal_plan_meals_${key}`] = await one(
      `insert into public.meal_plan_meals (account_id, plan_id, position, name) values ($1, $2, 0, 'Breakfast') returning id`,
      [ACCOUNT.a, fx[`meal_plans_${key}`]],
    );
    fx[`meal_plan_items_${key}`] = await one(
      `insert into public.meal_plan_items (account_id, plan_id, meal_id, position, food_name, grams)
       values ($1, $2, $3, 0, 'Fixture food', 100) returning id`,
      [ACCOUNT.a, fx[`meal_plans_${key}`], fx[`meal_plan_meals_${key}`]],
    );
    fx[`nutrition_targets_${key}`] = await one(
      `insert into public.nutrition_targets (account_id, client_id, starts_on, kcal, protein_g, carbs_g, fat_g)
       values ($1, $2, '2026-09-07', 2000, 150, 200, 60) returning id`,
      [ACCOUNT.a, client],
    );
    fx[`workout_logs_${key}`] = await one(
      `insert into public.workout_logs (account_id, client_id, performed_on, exercise_name, set_number)
       values ($1, $2, '2026-09-07', 'Fixture lift', 1) returning id`,
      [ACCOUNT.a, client],
    );
    fx[`imported_habit_answers_${key}`] = await one(
      `insert into public.imported_habit_answers (account_id, client_id, log_date, question_text, answer_text)
       values ($1, $2, '2026-09-07', 'Fixture question', 'Yes') returning id`,
      [ACCOUNT.a, client],
    );
    fx[`supplement_assignments_${key}`] = await one(
      `insert into public.supplement_assignments (account_id, client_id, supplement_id, dose, starts_on, created_by)
       values ($1, $2, $3, '1 g', '2026-09-07', $4) returning id`,
      [ACCOUNT.a, client, fx.supplement, U.ownerA],
    );
  }
});

afterAll(async () => {
  await db?.close();
});

describe('a linked client reads its own rows, and only its own, in each imported table', () => {
  for (const table of READ_TABLES) {
    it(`${table}: each client sees its own row and not the other; the team coach sees both; other accounts and anon see none`, async () => {
      const seesOwn = (client: string, key: string) =>
        run<{ n: number }>(db, client, `select count(*)::int as n from public.${table} where id = $1`, [fx[`${table}_${key}`]]);
      expect((await seesOwn(U.client1, 'c1')).rows[0].n).toBe(1);
      expect((await seesOwn(U.client1, 'c2')).rows[0].n).toBe(0);
      expect((await seesOwn(U.client2, 'c2')).rows[0].n).toBe(1);
      expect((await seesOwn(U.client2, 'c1')).rows[0].n).toBe(0);

      const inAccount = (user: string | null) =>
        run<{ n: number }>(db, user, `select count(*)::int as n from public.${table} where account_id = $1`, [ACCOUNT.a]);
      expect((await inAccount(U.client1)).rows[0].n).toBe(1);
      expect((await inAccount(U.coachA)).rows[0].n).toBe(2);
      expect((await inAccount(U.coachB)).rows[0].n).toBe(0);
      expect((await inAccount(U.clientB)).rows[0].n).toBe(0);
      // Anon has no grant on these tables at all, so the read is refused, not filtered.
      const anon = await inAccount(null);
      expect(anon.error, table).toContain('permission denied');
    });
  }
});

describe('a linked client writes none of the imported tables', () => {
  // A write that a client might try, for each table, against its own client. Each is valid for the table, so only the
  // row-level security decides.
  const WRITES: Record<string, { insert: string; params: (key: 'c1') => unknown[] }> = {
    body_metrics: {
      insert: `insert into public.body_metrics (account_id, client_id, metric, measured_on, original_value, original_unit, canonical_value)
               values ($1, $2, 'waist', '2026-11-03', 80, 'cm', 80)`,
      params: () => [ACCOUNT.a, CLIENT.c1],
    },
    imported_submissions: {
      insert: `insert into public.imported_submissions (account_id, client_id, kind, form_title, submitted_on)
               values ($1, $2, 'check_in', 'Client try', '2026-11-03')`,
      params: () => [ACCOUNT.a, CLIENT.c1],
    },
    imported_submission_answers: {
      insert: `insert into public.imported_submission_answers (account_id, submission_id, position, question_text)
               values ($1, $2, 5, 'Client try')`,
      params: () => [ACCOUNT.a, fx.imported_submissions_c1],
    },
    programs: {
      insert: `insert into public.programs (account_id, client_id, name, starts_on) values ($1, $2, 'Client try', '2026-11-03')`,
      params: () => [ACCOUNT.a, CLIENT.c1],
    },
    program_weeks: {
      insert: `insert into public.program_weeks (account_id, program_id, week_number) values ($1, $2, 9)`,
      params: () => [ACCOUNT.a, fx.programs_c1],
    },
    program_days: {
      insert: `insert into public.program_days (account_id, program_id, week_id, day_number) values ($1, $2, $3, 9)`,
      params: () => [ACCOUNT.a, fx.programs_c1, fx.program_weeks_c1],
    },
    program_day_exercises: {
      insert: `insert into public.program_day_exercises (account_id, program_id, day_id, position, exercise_name, sets)
               values ($1, $2, $3, 9, 'Client try', 1)`,
      params: () => [ACCOUNT.a, fx.programs_c1, fx.program_days_c1],
    },
    meal_plans: {
      insert: `insert into public.meal_plans (account_id, client_id, name, starts_on) values ($1, $2, 'Client try', '2026-11-03')`,
      params: () => [ACCOUNT.a, CLIENT.c1],
    },
    meal_plan_meals: {
      insert: `insert into public.meal_plan_meals (account_id, plan_id, position, name) values ($1, $2, 9, 'Client try')`,
      params: () => [ACCOUNT.a, fx.meal_plans_c1],
    },
    meal_plan_items: {
      insert: `insert into public.meal_plan_items (account_id, plan_id, meal_id, position, food_name, grams)
               values ($1, $2, $3, 9, 'Client try', 10)`,
      params: () => [ACCOUNT.a, fx.meal_plans_c1, fx.meal_plan_meals_c1],
    },
    nutrition_targets: {
      insert: `insert into public.nutrition_targets (account_id, client_id, starts_on, kcal, protein_g, carbs_g, fat_g)
               values ($1, $2, '2026-11-03', 1800, 120, 180, 60)`,
      params: () => [ACCOUNT.a, CLIENT.c1],
    },
    workout_logs: {
      insert: `insert into public.workout_logs (account_id, client_id, performed_on, exercise_name, set_number)
               values ($1, $2, '2026-11-03', 'Client try', 1)`,
      params: () => [ACCOUNT.a, CLIENT.c1],
    },
    imported_habit_answers: {
      insert: `insert into public.imported_habit_answers (account_id, client_id, log_date, question_text) values ($1, $2, '2026-11-03', 'Client try')`,
      params: () => [ACCOUNT.a, CLIENT.c1],
    },
    supplement_assignments: {
      insert: `insert into public.supplement_assignments (account_id, client_id, supplement_id, dose, starts_on, created_by)
               values ($1, $2, $3, '1 g', '2026-11-03', $4)`,
      params: () => [ACCOUNT.a, CLIENT.c1, fx.supplement2, U.ownerA],
    },
  };

  for (const table of READ_TABLES) {
    it(`${table}: insert is refused; update and delete change nothing`, async () => {
      const write = WRITES[table];
      const inserted = await run(db, U.client1, write.insert, write.params('c1'));
      expect(inserted.error, table).toContain('row-level security');

      const updated = await run(db, U.client1, `update public.${table} set account_id = account_id where account_id = $1`, [ACCOUNT.a]);
      expect(updated.affected, table).toBe(0);
      const deleted = await run(db, U.client1, `delete from public.${table} where account_id = $1`, [ACCOUNT.a]);
      expect(deleted.affected, table).toBe(0);

      expect(await count(`select count(*)::int as n from public.${table} where account_id = $1`, [ACCOUNT.a]), table).toBe(2);
    });
  }
});

describe('the database refuses what the format does not allow', () => {
  it('an item with an unknown count unit is refused', async () => {
    const result = await run(
      db,
      U.coachA,
      `insert into public.meal_plan_items (account_id, plan_id, meal_id, position, food_name, count_unit, count)
       values ($1, $2, $3, 1, 'Egg', 'cup', 2)`,
      [ACCOUNT.a, fx.meal_plans_c1, fx.meal_plan_meals_c1],
    );
    expect(result.error).toContain('check constraint');
  });

  it('an item with neither grams nor a count is refused (meal_plan_items_amount)', async () => {
    const result = await run(
      db,
      U.coachA,
      `insert into public.meal_plan_items (account_id, plan_id, meal_id, position, food_name) values ($1, $2, $3, 2, 'Egg')`,
      [ACCOUNT.a, fx.meal_plans_c1, fx.meal_plan_meals_c1],
    );
    expect(result.error).toContain('meal_plan_items_amount');
  });

  it('an item with a count and a unit, and no grams, is accepted', async () => {
    const result = await run(
      db,
      U.coachA,
      `insert into public.meal_plan_items (account_id, plan_id, meal_id, position, food_name, count_unit, count)
       values ($1, $2, $3, 3, 'Egg', 'piece', 2)`,
      [ACCOUNT.a, fx.meal_plans_c1, fx.meal_plan_meals_c1],
    );
    expect(result.error).toBeNull();
  });

  it('a program description longer than 2000 characters is refused', async () => {
    const result = await run(
      db,
      U.coachA,
      `insert into public.programs (account_id, client_id, name, starts_on, description) values ($1, $2, 'Long', '2026-11-03', $3)`,
      [ACCOUNT.a, CLIENT.c1, 'x'.repeat(2001)],
    );
    expect(result.error).toContain('check constraint');
  });

  it('a second habit answer for the same client, day and question is refused by the unique key', async () => {
    const result = await run(
      db,
      U.coachA,
      `insert into public.imported_habit_answers (account_id, client_id, log_date, question_text) values ($1, $2, '2026-09-07', 'Fixture question')`,
      [ACCOUNT.a, CLIENT.c1],
    );
    expect(result.error).toContain('duplicate key');
  });

  it('an imported habit answer is read-only: the coach cannot change it by hand (read_only_history)', async () => {
    const result = await run(db, U.coachA, `update public.imported_habit_answers set answer_text = 'Changed' where id = $1`, [fx.imported_habit_answers_c1]);
    expect(result.error).toContain('read_only_history');
  });
});

describe('the apply refuses what the database must not take, and writes nothing for it', () => {
  const clientPayload = (externalId: string) => ({
    clients: [{
      row: 2, external_id: externalId, name: 'Apply client', email: null, phone: null, birth_date: '1991-01-01', sex: null,
      start_date: null, goal: null, package: null, unit_pref: 'kg', timezone: null, needs_dob: false,
    }],
  });
  const emptyPayload = {
    meal_plans: [], nutrition_logs: [], workout_logs: [], supplements: [], body_metrics: [], check_ins: [],
    check_in_answers: [], intakes: [], intake_answers: [], exercises: [], programs: [], nutrition_targets: [],
    supplement_assignments: [], habit_answers: [],
  };
  const applyArgs = (source: string, payload: Record<string, unknown>) => ({
    p_account: ACCOUNT.a,
    p_source: source,
    p_file_name: 'extensions.zip',
    p_payload: payload,
    p_coach_confirmed: true,
    p_allow_under18: [],
  });

  it('a second habit answer for the same client, day and question, under another id, is refused (duplicate_habit_answer)', async () => {
    const first = await pgRpc(db, U.ownerA)('import_apply', applyArgs('ext-apply', {
      ...emptyPayload,
      ...clientPayload('EXT-1'),
      supplements: [{ row: 2, external_id: 'SUP-A', name: 'Apply supplement', default_dose: null, notes: null }],
      supplement_assignments: [{
        row: 2, external_id: 'SA-A', client_external_id: 'EXT-1', supplement_external_id: 'SUP-A', supplement_name: null,
        dose: '2 g', timing: null, starts_on: '2026-11-01', ends_on: null,
      }],
      habit_answers: [{
        row: 2, external_id: 'HA-A', client_external_id: 'EXT-1', log_date: '2026-11-02', question_text: 'Slept well?',
        answer_text: 'Yes', answer_number: null,
      }],
    }));
    expect(first.error).toBeNull();

    const second = await pgRpc(db, U.ownerA)('import_apply', applyArgs('ext-apply', {
      ...emptyPayload,
      habit_answers: [{
        row: 3, external_id: 'HA-B', client_external_id: 'EXT-1', log_date: '2026-11-02', question_text: 'Slept well?',
        answer_text: 'No', answer_number: null,
      }],
    }));
    expect(second.error?.message).toBe('duplicate_habit_answer');
    expect(await count(`select count(*)::int as n from public.imported_habit_answers where import_source = 'ext-apply'`)).toBe(1);
  });

  it('an assignment that names a supplement not in the library is refused (supplement_not_found), and nothing is written', async () => {
    const result = await pgRpc(db, U.ownerA)('import_apply', applyArgs('ext-missing', {
      ...emptyPayload,
      ...clientPayload('EXT-2'),
      supplement_assignments: [{
        row: 2, external_id: 'SA-X', client_external_id: 'EXT-2', supplement_external_id: 'NOPE', supplement_name: null,
        dose: '1 g', timing: null, starts_on: '2026-11-01', ends_on: null,
      }],
    }));
    expect(result.error?.message).toBe('supplement_not_found');
    expect(await count(`select count(*)::int as n from public.clients where import_source = 'ext-missing'`)).toBe(0);
  });

  it('an overlapping assignment of the same supplement for the same client is refused by the database (assignment_overlaps)', async () => {
    const result = await pgRpc(db, U.ownerA)('import_apply', applyArgs('ext-apply', {
      ...emptyPayload,
      supplement_assignments: [{
        row: 3, external_id: 'SA-B', client_external_id: 'EXT-1', supplement_external_id: null, supplement_name: 'Apply supplement',
        dose: '1 g', timing: null, starts_on: '2026-11-05', ends_on: null,
      }],
    }));
    expect(result.error?.message).toBe('assignment_overlaps');
  });
});

describe('the sample imports cleanly, a second run changes nothing, and the batch rolls back', () => {
  let firstBatch = '';

  it('the sample has no errors, and the first run writes its new rows', async () => {
    const files = Object.fromEntries(readZip(new Uint8Array(readFileSync(SAMPLE))).files);
    const zip = writeZip(files);
    const reader = pgReader(db, U.ownerA, ACCOUNT.a);
    const plan = await buildImportPlan({ zip, source: 'ext-sample', today: TODAY, reader, allowUnder18ExternalIds: [] });
    expect(plan.issues.filter((item) => item.severity === 'error')).toEqual([]);
    expect(plan.canApply).toBe(true);
    expect(plan.counts.supplement_assignments.ready).toBe(2);
    expect(plan.counts.habit_answers.ready).toBe(3);

    const applied = await applyImportPlan({ plan, accountId: ACCOUNT.a, source: 'ext-sample', fileName: 'sample.zip', coachConfirmed: true, rpc: pgRpc(db, U.ownerA) });
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;
    firstBatch = applied.batchId;
    expect(applied.counts.supplement_assignments).toEqual({ created: 2 });
    expect(applied.counts.imported_habit_answers).toEqual({ created: 3 });
    expect(applied.counts.meal_plan_items).toEqual({ created: 6 });

    const numbers = await superQuery<{ answer_number: string | null }>(
      db,
      `select answer_number::text as answer_number from public.imported_habit_answers where import_source = 'ext-sample' order by external_id`,
    );
    expect(numbers.map((row) => row.answer_number)).toEqual([null, '2.50', null]);
    const items = await superQuery<{ grams: string | null; count_unit: string | null; count: string | null }>(
      db,
      `select mi.grams::text as grams, mi.count_unit, mi.count::text as count
       from public.meal_plan_items mi join public.meal_plans mp on mp.id = mi.plan_id
       where mp.import_source = 'ext-sample' and mi.count_unit is not null order by mi.count_unit`,
    );
    expect(items).toEqual([
      { grams: null, count_unit: 'piece', count: '2.00' },
      { grams: null, count_unit: 'serving', count: '1.00' },
    ]);
    const plans = await superQuery<{ day_type: string | null; notes: string | null }>(
      db,
      `select day_type, notes from public.meal_plans where import_source = 'ext-sample'`,
    );
    expect(plans).toEqual([{ day_type: 'training', notes: 'Training-day plan. Sample note, invented.' }]);
    const programs = await superQuery<{ description: string | null }>(
      db,
      `select description from public.programs where import_source = 'ext-sample'`,
    );
    expect(programs[0].description).toContain('Sample description');
  });

  it('a second run of the same sample changes nothing: every count is unchanged, and no row is added', async () => {
    const before = await count(`select count(*)::int as n from public.imported_habit_answers where account_id = $1`, [ACCOUNT.a]);
    const files = Object.fromEntries(readZip(new Uint8Array(readFileSync(SAMPLE))).files);
    const plan = await buildImportPlan({ zip: writeZip(files), source: 'ext-sample', today: TODAY, reader: pgReader(db, U.ownerA, ACCOUNT.a), allowUnder18ExternalIds: [] });
    const applied = await applyImportPlan({ plan, accountId: ACCOUNT.a, source: 'ext-sample', fileName: 'sample.zip', coachConfirmed: true, rpc: pgRpc(db, U.ownerA) });
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;
    for (const [table, actions] of Object.entries(applied.counts)) {
      expect(Object.keys(actions), table).toEqual(['unchanged']);
    }
    expect(applied.counts.imported_habit_answers).toEqual({ unchanged: 3 });
    expect(applied.counts.supplement_assignments).toEqual({ unchanged: 2 });
    expect(await count(`select count(*)::int as n from public.imported_habit_answers where account_id = $1`, [ACCOUNT.a])).toBe(before);
  });

  it('rolling the first batch back removes its supplement assignments and habit answers', async () => {
    const result = await pgRpc(db, U.ownerA)('import_rollback', { p_batch: firstBatch });
    expect(result.error).toBeNull();
    const deleted = (result.data as { deleted: Record<string, Record<string, number>> }).deleted;
    expect(deleted.supplement_assignments).toEqual({ deleted: 2 });
    expect(deleted.imported_habit_answers).toEqual({ deleted: 3 });
    expect(await count(`select count(*)::int as n from public.supplement_assignments where import_source = 'ext-sample'`)).toBe(0);
    expect(await count(`select count(*)::int as n from public.imported_habit_answers where import_source = 'ext-sample'`)).toBe(0);
  });
});
