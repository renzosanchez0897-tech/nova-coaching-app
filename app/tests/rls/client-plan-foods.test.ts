import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabaseWithLatest, run } from './harness';
import { ACCOUNT, CLIENT, U, seed } from './fixtures';

// 20261211110000_client_plan_foods.sql. A client reads a coach's own food, and its servings, only when the food is in one
// of that client's nutrition plans. Other own foods, other clients and other coaches' foods stay hidden.

let db: PGlite;
let inPlan: string;
let notInPlan: string;

beforeAll(async () => {
  db = await createDatabaseWithLatest();
  await seed(db);

  const made = await run<{ id: string }>(
    db,
    U.coachA,
    `insert into public.foods (name, owner_account_id, created_by, category, kcal, protein_g, carbs_g, fat_g, fiber_g)
     values ($1, $2, $3, 'My Foods', 155, 13, 1, 11, 0) returning id`,
    ['Whole egg', ACCOUNT.a, U.coachA],
  );
  inPlan = made.rows[0].id;
  const spare = await run<{ id: string }>(
    db,
    U.coachA,
    `insert into public.foods (name, owner_account_id, created_by, category, kcal, protein_g, carbs_g, fat_g, fiber_g)
     values ($1, $2, $3, 'My Foods', 100, 1, 1, 1, 0) returning id`,
    ['Spare sauce', ACCOUNT.a, U.coachA],
  );
  notInPlan = spare.rows[0].id;

  await run(db, U.coachA, `insert into public.food_servings (food_id, label, grams, is_default) values ($1, 'one egg', 50, true)`, [inPlan]);

  const plan = await run(
    db,
    U.coachA,
    'select public.assign_nutrition_plan($1::uuid, $2::int, $3::numeric, $4::numeric, $5::numeric, $6::jsonb) as id',
    [CLIENT.c1, 2000, 150, 200, 60, JSON.stringify([{ name: 'Breakfast', items: [{ food_id: inPlan, grams: 100 }] }])],
  );
  expect(plan.error).toBeNull();
});

afterAll(async () => {
  await db?.close();
});

describe('a client reads a coach\'s own food when it is in their plan', () => {
  it('the client of the plan reads the food (allowed)', async () => {
    const rows = await run<{ id: string }>(db, U.client1, 'select id from public.foods where id = $1', [inPlan]);
    expect(rows.rows).toHaveLength(1);
  });

  it('the client of the plan reads its servings (allowed)', async () => {
    const rows = await run<{ id: string }>(db, U.client1, 'select id from public.food_servings where food_id = $1', [inPlan]);
    expect(rows.rows).toHaveLength(1);
  });

  it('the coach who owns the food still reads it (allowed)', async () => {
    const rows = await run<{ id: string }>(db, U.coachA, 'select id from public.foods where id = $1', [inPlan]);
    expect(rows.rows).toHaveLength(1);
  });

  it('a client who is not in the plan does not read the food (denied)', async () => {
    const rows = await run<{ id: string }>(db, U.client2, 'select id from public.foods where id = $1', [inPlan]);
    expect(rows.rows).toHaveLength(0);
  });

  it("a coach of another account does not read the food (denied)", async () => {
    const rows = await run<{ id: string }>(db, U.coachB, 'select id from public.foods where id = $1', [inPlan]);
    expect(rows.rows).toHaveLength(0);
  });

  it('the client does not read another own food that is not in their plan (denied)', async () => {
    const rows = await run<{ id: string }>(db, U.client1, 'select id from public.foods where id = $1', [notInPlan]);
    expect(rows.rows).toHaveLength(0);
  });

  it('starter foods stay readable by the client (unchanged)', async () => {
    const rows = await run<{ id: string }>(db, U.client1, "select id from public.foods where source_id = 'seed-chicken-breast'");
    expect(rows.rows).toHaveLength(1);
  });
});
