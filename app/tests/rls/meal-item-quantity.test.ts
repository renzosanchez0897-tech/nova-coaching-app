import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { createDatabaseWithLatest, run, superQuery } from './harness';
import { CLIENT, U, seed } from './fixtures';

// A plan item is grams or a count ("Qty") of the food's serving, never both and never neither.

let db: PGlite;
let rice: string;

const assignPlan = (user: string, clientId: string, meals: unknown[]) =>
  run<{ id: string }>(
    db,
    user,
    'select public.assign_nutrition_plan($1::uuid, $2::int, $3::numeric, $4::numeric, $5::numeric, $6::jsonb) as id',
    [clientId, 2000, 150, 200, 60, JSON.stringify(meals)],
  );

const itemsOf = (user: string, clientId: string) =>
  run<{ grams: string | null; quantity: string | null }>(
    db,
    user,
    `select i.grams, i.quantity from public.meal_items i
       join public.nutrition_meals m on m.id = i.meal_id
       join public.nutrition_plans p on p.id = m.plan_id
     where p.client_id = $1 and p.ended_at is null
     order by i.position`,
    [clientId],
  );

beforeAll(async () => {
  db = await createDatabaseWithLatest();
  await seed(db);
  rice = (await superQuery<{ id: string }>(db, `select id from public.foods where source_id = 'seed-rice-white'`))[0].id;
});

afterAll(async () => {
  await db?.close();
});

describe('meal item quantity', () => {
  it('saves a counted item next to a grams item, and the client reads both', async () => {
    const plan = await assignPlan(U.coachA, CLIENT.c1, [
      { name: 'Breakfast', items: [{ food_id: rice, quantity: 1 }, { food_id: rice, grams: 120 }] },
    ]);
    expect(plan.error).toBeNull();

    const coach = await itemsOf(U.coachA, CLIENT.c1);
    const amount = (value: string | null) => (value === null ? null : Number(value));
    expect(coach.rows.map((row) => [amount(row.grams), amount(row.quantity)])).toEqual([
      [null, 1],
      [120, null],
    ]);
    const client = await itemsOf(U.client1, CLIENT.c1);
    expect(client.rows).toHaveLength(2);
  });

  it('refuses an item with neither grams nor a quantity', async () => {
    const plan = await assignPlan(U.coachA, CLIENT.c1, [{ name: 'Lunch', items: [{ food_id: rice }] }]);
    expect(plan.error).toContain('meal_items_grams_or_quantity');
  });

  it('refuses an item with both grams and a quantity', async () => {
    const plan = await assignPlan(U.coachA, CLIENT.c1, [{ name: 'Lunch', items: [{ food_id: rice, grams: 100, quantity: 1 }] }]);
    expect(plan.error).toContain('meal_items_grams_or_quantity');
  });

  it('refuses a quantity above 1000', async () => {
    const plan = await assignPlan(U.coachA, CLIENT.c1, [{ name: 'Lunch', items: [{ food_id: rice, quantity: 1001 }] }]);
    expect(plan.error).toContain('meal_items_quantity_check');
  });
});
