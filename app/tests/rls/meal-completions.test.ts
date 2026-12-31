import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { createDatabaseWithLatest, run, superQuery } from './harness';
import { ACCOUNT, CLIENT, U, seed } from './fixtures';

// A client marks a meal of their own diet plan complete for a day. Each denied case sits next to an allowed case.

let db: PGlite;
let lunchC1: string; // a meal of client 1's current plan
let lunchC2: string; // a meal of client 2's current plan
let today: string;

const mark = (user: string, mealId: string, date: string, done: boolean) =>
  run(db, user, 'select public.set_meal_complete($1::uuid, $2::date, $3::boolean)', [mealId, date, done]);

const rowsFor = (mealId: string, date: string) =>
  superQuery<{ meal_id: string }>(
    db,
    'select meal_id from public.meal_completions where meal_id = $1 and log_date = $2::date',
    [mealId, date],
  );

beforeAll(async () => {
  db = await createDatabaseWithLatest();
  await seed(db);
  today = (await superQuery<{ d: string }>(db, 'select current_date::text as d'))[0].d;
  const chicken = (await superQuery<{ id: string }>(db, `select id from public.foods where source_id = 'seed-chicken-breast'`))[0].id;

  const plan1 = await run<{ id: string }>(
    db,
    U.coachA,
    'select public.assign_nutrition_plan($1::uuid, $2::int, $3::numeric, $4::numeric, $5::numeric, $6::jsonb) as id',
    [CLIENT.c1, 2000, 150, 200, 60, JSON.stringify([{ name: 'Lunch', items: [{ food_id: chicken, grams: 150 }] }])],
  );
  expect(plan1.error).toBeNull();
  const plan2 = await run<{ id: string }>(
    db,
    U.coachA,
    'select public.assign_nutrition_plan($1::uuid, $2::int, $3::numeric, $4::numeric, $5::numeric, $6::jsonb) as id',
    [CLIENT.c2, 1800, 120, 180, 50, JSON.stringify([{ name: 'Lunch', items: [{ food_id: chicken, grams: 120 }] }])],
  );
  expect(plan2.error).toBeNull();

  lunchC1 = (await superQuery<{ id: string }>(
    db,
    `select m.id from public.nutrition_meals m join public.nutrition_plans p on p.id = m.plan_id where p.client_id = $1 and p.ended_at is null`,
    [CLIENT.c1],
  ))[0].id;
  lunchC2 = (await superQuery<{ id: string }>(
    db,
    `select m.id from public.nutrition_meals m join public.nutrition_plans p on p.id = m.plan_id where p.client_id = $1 and p.ended_at is null`,
    [CLIENT.c2],
  ))[0].id;
});

afterAll(async () => {
  await db?.close();
});

describe('a client marks their own meal complete for a day', () => {
  it('client 1 marks a meal of their own plan complete (allowed); client 2 cannot mark it (denied)', async () => {
    const denied = await mark(U.client2, lunchC1, today, true);
    expect(denied.error).not.toBeNull();
    expect(await rowsFor(lunchC1, today)).toHaveLength(0);

    const allowed = await mark(U.client1, lunchC1, today, true);
    expect(allowed.error).toBeNull();
    expect(await rowsFor(lunchC1, today)).toHaveLength(1);
  });

  it('marking the same meal twice keeps one row', async () => {
    const again = await mark(U.client1, lunchC1, today, true);
    expect(again.error).toBeNull();
    expect(await rowsFor(lunchC1, today)).toHaveLength(1);
  });

  it('a client cannot mark a meal of another client’s plan, even one that is not theirs to see (denied)', async () => {
    const attempt = await mark(U.client1, lunchC2, today, true);
    expect(attempt.error).not.toBeNull();
  });

  it('taking the mark off removes the row (allowed)', async () => {
    const off = await mark(U.client1, lunchC1, today, false);
    expect(off.error).toBeNull();
    expect(await rowsFor(lunchC1, today)).toHaveLength(0);
  });

  it('a day outside the window is refused (denied), and today is accepted (allowed)', async () => {
    const old = await mark(U.client1, lunchC1, '2020-01-01', true);
    expect(old.error).toContain('outside_window');
    const ok = await mark(U.client1, lunchC1, today, true);
    expect(ok.error).toBeNull();
  });

  it('a meal of a plan that has ended cannot be marked (denied)', async () => {
    await superQuery(db, `update public.nutrition_plans set ended_at = now() where client_id = $1 and ended_at is null`, [CLIENT.c2]);
    const attempt = await mark(U.client2, lunchC2, today, true);
    expect(attempt.error).not.toBeNull();
    await superQuery(db, `update public.nutrition_plans set ended_at = null where client_id = $1`, [CLIENT.c2]);
  });
});

describe('nobody writes the rows except set_meal_complete', () => {
  it('a client cannot insert a completion directly (denied)', async () => {
    const insert = await run(
      db,
      U.client1,
      'insert into public.meal_completions (account_id, client_id, meal_id, log_date) values ($1, $2, $3, $4::date)',
      [ACCOUNT.a, CLIENT.c1, lunchC1, today],
    );
    expect(insert.error).not.toBeNull();
  });
});

describe('reading the completions', () => {
  it('client 1 reads their own marks; client 2 reads none of them (denied)', async () => {
    await mark(U.client1, lunchC1, today, true);
    const own = await run(db, U.client1, 'select meal_id from public.meal_completions where log_date = $1::date', [today]);
    expect(own.rows).toHaveLength(1);
    const other = await run(db, U.client2, 'select meal_id from public.meal_completions where client_id = $1', [CLIENT.c1]);
    expect(other.rows).toHaveLength(0);
  });

  it('the coach of account A reads them (allowed); the coach of account B reads none (denied)', async () => {
    const coach = await run(db, U.coachA, 'select meal_id from public.meal_completions where client_id = $1', [CLIENT.c1]);
    expect(coach.rows.length).toBeGreaterThan(0);
    const outsider = await run(db, U.coachB, 'select meal_id from public.meal_completions where account_id = $1', [ACCOUNT.a]);
    expect(outsider.rows).toHaveLength(0);
  });
});
