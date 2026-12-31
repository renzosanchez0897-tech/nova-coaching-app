import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { ACCOUNT, CLIENT, U, seed } from './fixtures';
import { MIGRATIONS_DIR, asSuperuser, createDatabase, run, superQuery } from './harness';

// "Use as current plan" for an imported program and an imported meal plan (20261119170000_use_imported_plans.sql), on
// PGlite. The owner can; a team coach cannot. Every check runs before any write, and a blocked copy lists what blocks it.
// Invented fixtures only.

const MIGRATIONS = [
  '20261118110000_supplements_habits.sql',
  '20261118120000_privacy_supplements_habits.sql',
  '20261118130000_supplements_habits_fixes.sql',
  '20261119100000_import_schema.sql',
  '20261119110000_import_history.sql',
  '20261119120000_import_apply.sql',
  '20261119140000_import_extensions.sql',
  '20261119170000_use_imported_plans.sql',
  '20261119180000_food_aliases.sql',
];

const START = '2026-12-01';

let db: PGlite;
const fx: Record<string, string> = {};

async function one(sql: string, params: unknown[] = []): Promise<string> {
  return (await superQuery<{ id: string }>(db, sql, params))[0].id;
}

const count = async (sql: string, params: unknown[] = []): Promise<number> =>
  (await superQuery<{ n: number }>(db, sql, params))[0].n;

type Result = Record<string, unknown>;

async function call(user: string | null, sql: string, params: unknown[]): Promise<{ error: string | null; result: Result | null }> {
  const outcome = await run<{ result: Result }>(db, user, sql, params);
  return { error: outcome.error, result: outcome.rows[0]?.result ?? null };
}

const useProgram = (user: string, program: string, commit: boolean) =>
  call(user, 'select public.use_imported_program($1, $2, $3) as result', [program, START, commit]);
const useMealPlan = (user: string, plan: string, commit: boolean) =>
  call(user, 'select public.use_imported_meal_plan($1, $2, $3) as result', [plan, START, commit]);

beforeAll(async () => {
  db = await createDatabase();
  for (const file of MIGRATIONS) {
    await asSuperuser(db);
    await db.exec(readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8'));
  }
  await seed(db);

  // Foods the meal plans use. The food library is global, so these are added for the test.
  fx.rice = await one(`insert into public.foods (source_id, name, kcal, protein_g, carbs_g, fat_g, fiber_g) values ('fixture-rice', 'Fixture rice', 130, 3, 28, 0, 0) returning id`);
  fx.oats = await one(`insert into public.foods (source_id, name, kcal, protein_g, carbs_g, fat_g, fiber_g) values ('fixture-oats', 'Fixture oats', 380, 13, 60, 7, 10) returning id`);
  fx.egg = await one(`insert into public.foods (source_id, name, kcal, protein_g, carbs_g, fat_g, fiber_g) values ('fixture-egg', 'Fixture egg', 70, 6, 0, 5, 0) returning id`);
  // An account exercise the program uses, and the starter exercise 'Barbell bench press' (matched in another case).
  await superQuery(db, `insert into public.exercises (account_id, name, muscle_group, created_by) values ($1, 'Fixture press', 'Chest', $2)`, [ACCOUNT.a, U.ownerA]);

  // An imported program for client one: two weeks, two days each, four days in all.
  fx.program = await one(
    `insert into public.programs (account_id, client_id, name, starts_on, read_only, description)
     values ($1, $2, 'Fixture strength block', '2026-09-07', true, 'Four days. Fixture description.') returning id`,
    [ACCOUNT.a, CLIENT.c1],
  );
  const week1 = await one(`insert into public.program_weeks (account_id, program_id, week_number) values ($1, $2, 1) returning id`, [ACCOUNT.a, fx.program]);
  const week2 = await one(`insert into public.program_weeks (account_id, program_id, week_number) values ($1, $2, 2) returning id`, [ACCOUNT.a, fx.program]);
  const day = (week: string, n: number, title: string | null, notes: string | null) =>
    one(
      `insert into public.program_days (account_id, program_id, week_id, day_number, title, notes) values ($1, $2, $3, $4, $5, $6) returning id`,
      [ACCOUNT.a, fx.program, week, n, title, notes],
    );
  const d11 = await day(week1, 1, 'Push', 'Warm up for ten minutes.');
  const d12 = await day(week1, 2, 'Pull', null);
  const d21 = await day(week2, 1, 'Legs', null);
  const d22 = await day(week2, 2, null, null);
  const exercise = (dayId: string, position: number, name: string, sets: number, reps: string | null, rest: number | null, notes: string | null) =>
    superQuery(
      db,
      `insert into public.program_day_exercises (account_id, program_id, day_id, position, exercise_name, sets, reps, rest_seconds, notes)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [ACCOUNT.a, fx.program, dayId, position, name, sets, reps, rest, notes],
    );
  await exercise(d11, 0, 'Fixture press', 3, '8', 120, 'Keep the elbows in.');
  await exercise(d11, 1, 'barbell bench press', 3, '10', 90, null);
  await exercise(d12, 0, 'Fixture press', 4, '6', null, null);
  await exercise(d21, 0, 'Barbell Bench Press', 3, '8', 60, null);
  await exercise(d22, 0, 'Fixture press', 2, '12', 60, null);

  // A program with one exercise that is not in any library, and one with too many sets.
  fx.badProgram = await one(
    `insert into public.programs (account_id, client_id, name, starts_on, read_only) values ($1, $2, 'Fixture bad block', '2026-09-07', true) returning id`,
    [ACCOUNT.a, CLIENT.c1],
  );
  const badWeek = await one(`insert into public.program_weeks (account_id, program_id, week_number) values ($1, $2, 1) returning id`, [ACCOUNT.a, fx.badProgram]);
  const badDay = await one(`insert into public.program_days (account_id, program_id, week_id, day_number) values ($1, $2, $3, 1) returning id`, [ACCOUNT.a, fx.badProgram, badWeek]);
  await superQuery(
    db,
    `insert into public.program_day_exercises (account_id, program_id, day_id, position, exercise_name, sets, reps)
     values ($1, $2, $3, 0, 'Fixture unknown lift', 3, '8'), ($1, $2, $3, 1, 'Fixture press', 12, '8')`,
    [ACCOUNT.a, fx.badProgram, badDay],
  );

  // An imported meal plan for client one with grams only; a target for client one from before the start date.
  await superQuery(
    db,
    `insert into public.nutrition_targets (account_id, client_id, starts_on, kcal, protein_g, carbs_g, fat_g)
     values ($1, $2, '2026-08-01', 2100, 150, 200, 60)`,
    [ACCOUNT.a, CLIENT.c1],
  );
  fx.plan = await one(
    `insert into public.meal_plans (account_id, client_id, name, starts_on, read_only) values ($1, $2, 'Fixture meal plan', '2026-09-01', true) returning id`,
    [ACCOUNT.a, CLIENT.c1],
  );
  const breakfast = await one(`insert into public.meal_plan_meals (account_id, plan_id, position, name) values ($1, $2, 0, 'Breakfast') returning id`, [ACCOUNT.a, fx.plan]);
  const lunch = await one(`insert into public.meal_plan_meals (account_id, plan_id, position, name) values ($1, $2, 1, 'Lunch') returning id`, [ACCOUNT.a, fx.plan]);
  await superQuery(
    db,
    `insert into public.meal_plan_items (account_id, plan_id, meal_id, position, food_name, food_id, grams)
     values ($1, $2, $3, 0, 'Fixture oats', $4, 50), ($1, $2, $3, 1, 'Fixture rice', $5, 100)`,
    [ACCOUNT.a, fx.plan, breakfast, fx.oats, fx.rice],
  );
  await superQuery(
    db,
    `insert into public.meal_plan_items (account_id, plan_id, meal_id, position, food_name, food_id, grams)
     values ($1, $2, $3, 0, 'Fixture rice', $4, 150)`,
    [ACCOUNT.a, fx.plan, lunch, fx.rice],
  );

  // A plan with an unmatched food, a plan with a count item, and a plan for client two, which has no target.
  fx.unmatchedPlan = await one(
    `insert into public.meal_plans (account_id, client_id, name, starts_on, read_only) values ($1, $2, 'Fixture unmatched plan', '2026-09-01', true) returning id`,
    [ACCOUNT.a, CLIENT.c1],
  );
  const um = await one(`insert into public.meal_plan_meals (account_id, plan_id, position, name) values ($1, $2, 0, 'Dinner') returning id`, [ACCOUNT.a, fx.unmatchedPlan]);
  await superQuery(db, `insert into public.meal_plan_items (account_id, plan_id, meal_id, position, food_name, grams) values ($1, $2, $3, 0, 'Fixture mystery stew', 200)`, [ACCOUNT.a, fx.unmatchedPlan, um]);
  fx.countPlan = await one(
    `insert into public.meal_plans (account_id, client_id, name, starts_on, read_only) values ($1, $2, 'Fixture count plan', '2026-09-01', true) returning id`,
    [ACCOUNT.a, CLIENT.c1],
  );
  const cm = await one(`insert into public.meal_plan_meals (account_id, plan_id, position, name) values ($1, $2, 0, 'Breakfast') returning id`, [ACCOUNT.a, fx.countPlan]);
  await superQuery(
    db,
    `insert into public.meal_plan_items (account_id, plan_id, meal_id, position, food_name, count_unit, count) values ($1, $2, $3, 0, 'Fixture egg', 'piece', 2)`,
    [ACCOUNT.a, fx.countPlan, cm],
  );
  fx.c2Plan = await one(
    `insert into public.meal_plans (account_id, client_id, name, starts_on, read_only) values ($1, $2, 'Fixture client two plan', '2026-09-01', true) returning id`,
    [ACCOUNT.a, CLIENT.c2],
  );
  const c2m = await one(`insert into public.meal_plan_meals (account_id, plan_id, position, name) values ($1, $2, 0, 'Breakfast') returning id`, [ACCOUNT.a, fx.c2Plan]);
  await superQuery(db, `insert into public.meal_plan_items (account_id, plan_id, meal_id, position, food_name, grams) values ($1, $2, $3, 0, 'Fixture rice', 100)`, [ACCOUNT.a, fx.c2Plan, c2m]);

  // Client one has an active plan from August, which the copy must end on the start date.
  fx.activePlan = await one(
    `insert into public.nutrition_plans (account_id, client_id, kcal_target, protein_target_g, carbs_target_g, fat_target_g, assigned_at)
     values ($1, $2, 1800, 120, 180, 50, '2026-08-15T09:00:00Z') returning id`,
    [ACCOUNT.a, CLIENT.c1],
  );
});

afterAll(async () => {
  await db?.close();
});

describe('a program becomes one workout per day, and one assignment per day', () => {
  it('the preview counts the workouts and assignments, and writes nothing', async () => {
    const before = await count(`select count(*)::int as n from public.workouts where account_id = $1`, [ACCOUNT.a]);
    const outcome = await useProgram(U.ownerA, fx.program, false);
    expect(outcome.error).toBeNull();
    expect(outcome.result).toMatchObject({
      ok: true, committed: false, workouts: 4, assignments: 4, exercises: 5,
      first_date: START, last_date: '2026-12-04', existing_copies: 0, notes_not_copied: 1,
    });
    expect(await count(`select count(*)::int as n from public.workouts where account_id = $1`, [ACCOUNT.a])).toBe(before);
  });

  it('the owner gets one workout per day, named "<program name>, day N", with the day title in its notes', async () => {
    const outcome = await useProgram(U.ownerA, fx.program, true);
    expect(outcome.error).toBeNull();
    expect(outcome.result).toMatchObject({ ok: true, committed: true, workouts: 4, assignments: 4, notes_not_copied: 1 });
    const names = await superQuery<{ name: string; notes: string | null }>(
      db,
      `select name, notes from public.workouts where account_id = $1 and name like 'Fixture strength block, day %' order by name`,
      [ACCOUNT.a],
    );
    expect(names).toEqual([
      { name: 'Fixture strength block, day 1', notes: 'Push · Warm up for ten minutes.' },
      { name: 'Fixture strength block, day 2', notes: 'Pull' },
      { name: 'Fixture strength block, day 3', notes: 'Legs' },
      { name: 'Fixture strength block, day 4', notes: null },
    ]);
  });

  it('the assignments fall on the start date and each day after it, with the copied exercises', async () => {
    const assigned = await superQuery<{ workout_name: string; assigned_on: string; exercises: number }>(
      db,
      `select a.workout_name, a.assigned_on::text as assigned_on,
              (select count(*)::int from public.assignment_exercises ae where ae.assignment_id = a.id) as exercises
       from public.assignments a
       where a.client_id = $1 and a.workout_name like 'Fixture strength block, day %'
       order by a.assigned_on`,
      [CLIENT.c1],
    );
    expect(assigned).toEqual([
      { workout_name: 'Fixture strength block, day 1', assigned_on: '2026-12-01', exercises: 2 },
      { workout_name: 'Fixture strength block, day 2', assigned_on: '2026-12-02', exercises: 1 },
      { workout_name: 'Fixture strength block, day 3', assigned_on: '2026-12-03', exercises: 1 },
      { workout_name: 'Fixture strength block, day 4', assigned_on: '2026-12-04', exercises: 1 },
    ]);
    const copied = await superQuery<{ exercise_name: string; sets: number; reps: string; rest_seconds: number }>(
      db,
      `select ae.exercise_name, ae.sets, ae.reps, ae.rest_seconds from public.assignment_exercises ae
       join public.assignments a on a.id = ae.assignment_id
       where a.assigned_on = '2026-12-01' and a.workout_name = 'Fixture strength block, day 1'
       order by ae.position`,
      [],
    );
    expect(copied).toEqual([
      { exercise_name: 'Fixture press', sets: 3, reps: '8', rest_seconds: 120 },
      { exercise_name: 'Barbell bench press', sets: 3, reps: '10', rest_seconds: 90 },
    ]);
  });

  it('a second use creates new copies, and the preview says there are copies already (nothing is replaced silently)', async () => {
    const preview = await useProgram(U.ownerA, fx.program, false);
    expect(preview.result).toMatchObject({ existing_copies: 1 });
    const again = await useProgram(U.ownerA, fx.program, true);
    expect(again.result).toMatchObject({ ok: true, committed: true, workouts: 4 });
    expect(await count(`select count(*)::int as n from public.workouts where account_id = $1 and name = 'Fixture strength block, day 1'`, [ACCOUNT.a])).toBe(2);
  });
});

describe('a blocked program stops with a list, and writes nothing', () => {
  it('an exercise with no match and a set count the app does not allow are listed', async () => {
    const before = await count(`select count(*)::int as n from public.workouts where account_id = $1 and name like 'Fixture bad block%'`, [ACCOUNT.a]);
    const outcome = await useProgram(U.ownerA, fx.badProgram, true);
    expect(outcome.error).toBeNull();
    expect(outcome.result).toMatchObject({ ok: false, committed: false, reason: 'not_copyable', unmatched_exercises: ['Fixture unknown lift'] });
    expect((outcome.result?.problems as unknown[]).length).toBeGreaterThan(0);
    expect(await count(`select count(*)::int as n from public.workouts where account_id = $1 and name like 'Fixture bad block%'`, [ACCOUNT.a])).toBe(before);
  });
});

describe('an imported meal plan replaces the current plan, from the start date', () => {
  it('the preview shows the target and the current plan, and writes nothing', async () => {
    const outcome = await useMealPlan(U.ownerA, fx.plan, false);
    expect(outcome.result).toMatchObject({
      ok: true, committed: false, start: START, meals: 2, items: 3,
      target: { kcal: 2100, starts_on: '2026-08-01' }, current_plan: { kcal_target: 1800, assigned_on: '2026-08-15' },
    });
    expect(await count(`select count(*)::int as n from public.nutrition_plans where client_id = $1 and ended_at is null`, [CLIENT.c1])).toBe(1);
  });

  it('the owner ends the old plan on the start date and starts the new one, with its meals and items', async () => {
    const outcome = await useMealPlan(U.ownerA, fx.plan, true);
    expect(outcome.error).toBeNull();
    expect(outcome.result).toMatchObject({ ok: true, committed: true, meals: 2, items: 3, ended_plan_id: fx.activePlan });
    const ended = await superQuery<{ ended_on: string }>(db, `select ended_at::date::text as ended_on from public.nutrition_plans where id = $1`, [fx.activePlan]);
    expect(ended).toEqual([{ ended_on: START }]);
    const active = await superQuery<{ kcal_target: number; id: string }>(
      db,
      `select kcal_target, id from public.nutrition_plans where client_id = $1 and ended_at is null`,
      [CLIENT.c1],
    );
    expect(active).toHaveLength(1);
    expect(active[0].kcal_target).toBe(2100);
    expect(await count(`select count(*)::int as n from public.nutrition_meals where plan_id = $1`, [active[0].id])).toBe(2);
    expect(await count(`select count(*)::int as n from public.meal_items mi join public.nutrition_meals m on m.id = mi.meal_id where m.plan_id = $1`, [active[0].id])).toBe(3);
  });

  it('the imported plan is kept as it was', async () => {
    expect(await count(`select count(*)::int as n from public.meal_plan_items where plan_id = $1`, [fx.plan])).toBe(3);
  });
});

describe('a meal copy stops with a plain message or a list, and writes nothing', () => {
  it('a client with no target on or before the start date is stopped with a plain message', async () => {
    const outcome = await useMealPlan(U.ownerA, fx.c2Plan, true);
    expect(outcome.result).toMatchObject({ ok: false, committed: false, reason: 'no_target' });
    expect(await count(`select count(*)::int as n from public.nutrition_plans where client_id = $1`, [CLIENT.c2])).toBe(0);
  });

  it('a food with no match is listed, and nothing is written', async () => {
    const before = await count(`select count(*)::int as n from public.nutrition_plans where client_id = $1 and ended_at is null`, [CLIENT.c1]);
    const outcome = await useMealPlan(U.ownerA, fx.unmatchedPlan, true);
    expect(outcome.result).toMatchObject({ ok: false, committed: false, reason: 'not_copyable', unmatched_foods: ['Fixture mystery stew'] });
    expect(await count(`select count(*)::int as n from public.nutrition_plans where client_id = $1 and ended_at is null`, [CLIENT.c1])).toBe(before);
  });

  it('a count item (no grams) is listed, because the app meal item needs grams', async () => {
    const outcome = await useMealPlan(U.ownerA, fx.countPlan, true);
    expect(outcome.result).toMatchObject({ ok: false, committed: false, reason: 'not_copyable', count_items: ['Fixture egg'] });
  });
});

describe('only the owner can do either copy, and nothing is sent', () => {
  it('a team coach is refused for both, and nothing is written', async () => {
    const programs = await count(`select count(*)::int as n from public.workouts where account_id = $1`, [ACCOUNT.a]);
    const plans = await count(`select count(*)::int as n from public.nutrition_plans where client_id = $1`, [CLIENT.c1]);
    expect((await useProgram(U.coachA, fx.program, true)).error).toContain('not_allowed');
    expect((await useMealPlan(U.coachA, fx.plan, true)).error).toContain('not_allowed');
    expect(await count(`select count(*)::int as n from public.workouts where account_id = $1`, [ACCOUNT.a])).toBe(programs);
    expect(await count(`select count(*)::int as n from public.nutrition_plans where client_id = $1`, [CLIENT.c1])).toBe(plans);
  });

  it('a linked client is refused', async () => {
    expect((await useProgram(U.client1, fx.program, true)).error).toContain('not_allowed');
  });

  it('nothing is sent: no message is written, and the client keeps its join state and code', async () => {
    const messages = await count(`select count(*)::int as n from public.messages`);
    const conversations = await count(`select count(*)::int as n from public.conversations`);
    const before = await superQuery<{ status: string; join_code_hash: string | null }>(
      db,
      `select status, join_code_hash from public.clients where id = $1`,
      [CLIENT.c1],
    );
    await useProgram(U.ownerA, fx.program, true);
    await useMealPlan(U.ownerA, fx.plan, true);
    expect(await count(`select count(*)::int as n from public.messages`)).toBe(messages);
    expect(await count(`select count(*)::int as n from public.conversations`)).toBe(conversations);
    expect(await superQuery(db, `select status, join_code_hash from public.clients where id = $1`, [CLIENT.c1])).toEqual(before);
  });
});
