import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { createDatabaseWithLatest, run, superQuery } from './harness';
import { ACCOUNT, CLIENT, U, seed } from './fixtures';

// Phase 3: a client ticks single foods of their meal plan, the meal follows its foods, and the coach's template
// instructions reach the client. Each denied case sits next to an allowed case.

const MIGRATION = path.resolve(__dirname, '../../../supabase/migrations/20261213100000_food_ticks_plan_instructions.sql');

let db: PGlite;
let today: string;
let chicken: string;
let template: string;
let lunch: string; // client 1's meal with two foods
let items: string[]; // its two foods
let mealC2Item: string; // a food of client 2's plan

const assign = (user: string, client: string, meals: unknown, templateId?: string | null) =>
  templateId === undefined
    ? run<{ id: string }>(db, user, 'select public.assign_nutrition_plan($1::uuid, $2::int, $3::numeric, $4::numeric, $5::numeric, $6::jsonb) as id', [
        client,
        2000,
        150,
        200,
        60,
        JSON.stringify(meals),
      ])
    : run<{ id: string }>(
        db,
        user,
        'select public.assign_nutrition_plan($1::uuid, $2::int, $3::numeric, $4::numeric, $5::numeric, $6::jsonb, $7::uuid) as id',
        [client, 2000, 150, 200, 60, JSON.stringify(meals), templateId],
      );

const tickFood = (user: string, item: string, done: boolean, date = today) =>
  run<{ complete: boolean }>(db, user, 'select public.set_food_eaten($1::uuid, $2::date, $3::boolean) as complete', [item, date, done]);
const tickMeal = (user: string, meal: string, done: boolean) =>
  run(db, user, 'select public.set_meal_complete($1::uuid, $2::date, $3::boolean)', [meal, today, done]);
const ticked = async () =>
  (await superQuery<{ meal_item_id: string }>(db, 'select meal_item_id from public.meal_item_completions where client_id = $1 and log_date = $2::date', [CLIENT.c1, today])).map(
    (row) => row.meal_item_id,
  );
const mealDone = async () =>
  (await superQuery(db, 'select 1 from public.meal_completions where meal_id = $1 and log_date = $2::date', [lunch, today])).length === 1;

beforeAll(async () => {
  db = await createDatabaseWithLatest();
  await seed(db);
  today = (await superQuery<{ d: string }>(db, 'select current_date::text as d'))[0].d;
  chicken = (await superQuery<{ id: string }>(db, `select id from public.foods where source_id = 'seed-chicken-breast'`))[0].id;
  template = (
    await superQuery<{ id: string }>(
      db,
      `insert into public.meal_plan_templates (account_id, name, plan_type, document) values ($1, 'Cut', 'food', $2::jsonb) returning id`,
      [ACCOUNT.a, JSON.stringify({ instructions: '1 SERVING OF FRUITS (pick one option)' })],
    )
  )[0].id;

  const plan1 = await assign(U.coachA, CLIENT.c1, [{ name: 'Lunch', items: [{ food_id: chicken, grams: 150 }, { food_id: chicken, grams: 50 }] }], template);
  expect(plan1.error).toBeNull();
  const plan2 = await assign(U.coachA, CLIENT.c2, [{ name: 'Lunch', items: [{ food_id: chicken, grams: 120 }] }]);
  expect(plan2.error).toBeNull();

  const rows = await superQuery<{ meal: string; item: string }>(
    db,
    `select m.id as meal, i.id as item from public.meal_items i join public.nutrition_meals m on m.id = i.meal_id
     join public.nutrition_plans p on p.id = m.plan_id where p.client_id = $1 and p.ended_at is null order by i.position`,
    [CLIENT.c1],
  );
  lunch = rows[0].meal;
  items = rows.map((row) => row.item);
  mealC2Item = (
    await superQuery<{ item: string }>(
      db,
      `select i.id as item from public.meal_items i join public.nutrition_meals m on m.id = i.meal_id
       join public.nutrition_plans p on p.id = m.plan_id where p.client_id = $1 and p.ended_at is null`,
      [CLIENT.c2],
    )
  )[0].item;
});

afterAll(async () => {
  await db?.close();
});

describe('ticking single foods', () => {
  it('client 2 cannot tick a food of client 1 (denied); client 1 can (allowed), and the meal is not complete yet', async () => {
    const denied = await tickFood(U.client2, items[0], true);
    expect(denied.error).not.toBeNull();
    const allowed = await tickFood(U.client1, items[0], true);
    expect(allowed.error).toBeNull();
    expect(allowed.rows[0].complete).toBe(false);
    expect(await ticked()).toEqual([items[0]]);
    expect(await mealDone()).toBe(false);
  });

  it('ticking the last food completes the meal; unticking one takes the meal mark off', async () => {
    const last = await tickFood(U.client1, items[1], true);
    expect(last.rows[0].complete).toBe(true);
    expect(await mealDone()).toBe(true);
    const off = await tickFood(U.client1, items[0], false);
    expect(off.rows[0].complete).toBe(false);
    expect(await mealDone()).toBe(false);
    expect(await ticked()).toEqual([items[1]]);
  });

  it('a day outside the window is refused (denied)', async () => {
    const old = await tickFood(U.client1, items[0], true, '2020-01-01');
    expect(old.error).toContain('outside_window');
  });

  it('a client cannot tick a food of another client, even from their own account (denied)', async () => {
    const attempt = await tickFood(U.client1, mealC2Item, true);
    expect(attempt.error).not.toBeNull();
  });

  it('a client cannot write a food tick directly (denied)', async () => {
    const insert = await run(db, U.client1, 'insert into public.meal_item_completions (account_id, client_id, meal_item_id, log_date) values ($1, $2, $3, $4::date)', [
      ACCOUNT.a,
      CLIENT.c1,
      items[0],
      today,
    ]);
    expect(insert.error).not.toBeNull();
  });
});

describe('ticking a whole meal', () => {
  it('ticks every food, and taking it off clears them', async () => {
    expect((await tickMeal(U.client1, lunch, true)).error).toBeNull();
    expect((await ticked()).sort()).toEqual([...items].sort());
    expect(await mealDone()).toBe(true);
    expect((await tickMeal(U.client1, lunch, false)).error).toBeNull();
    expect(await ticked()).toEqual([]);
    expect(await mealDone()).toBe(false);
  });

  it('a meal marked complete before food ticks existed keeps its other foods ticked when one is unticked', async () => {
    await superQuery(db, 'insert into public.meal_completions (account_id, client_id, meal_id, log_date) values ($1, $2, $3, $4::date)', [ACCOUNT.a, CLIENT.c1, lunch, today]);
    const off = await tickFood(U.client1, items[0], false);
    expect(off.error).toBeNull();
    expect(await ticked()).toEqual([items[1]]);
    expect(await mealDone()).toBe(false);
  });
});

describe('reading food ticks', () => {
  it('client 1 and their coach read them (allowed); client 2 and the other account coach read none (denied)', async () => {
    expect((await run(db, U.client1, 'select meal_item_id from public.meal_item_completions')).rows.length).toBeGreaterThan(0);
    expect((await run(db, U.coachA, 'select meal_item_id from public.meal_item_completions where client_id = $1', [CLIENT.c1])).rows.length).toBeGreaterThan(0);
    expect((await run(db, U.client2, 'select meal_item_id from public.meal_item_completions where client_id = $1', [CLIENT.c1])).rows).toHaveLength(0);
    expect((await run(db, U.coachB, 'select meal_item_id from public.meal_item_completions where account_id = $1', [ACCOUNT.a])).rows).toHaveLength(0);
  });
});

describe("the coach's plan instructions", () => {
  const read = (user: string) => run<{ name: string; instructions: string | null }>(db, user, 'select * from public.my_plan_template()');

  it('client 1 reads the name and instructions of the template their plan came from; client 2 (no template) reads none', async () => {
    expect((await read(U.client1)).rows).toEqual([{ name: 'Cut', instructions: '1 SERVING OF FRUITS (pick one option)' }]);
    expect((await read(U.client2)).rows).toHaveLength(0);
  });

  it('a later edit to the template instructions reaches the client; blank instructions read as none', async () => {
    await superQuery(db, `update public.meal_plan_templates set document = $2::jsonb where id = $1`, [template, JSON.stringify({ instructions: 'Drink water' })]);
    expect((await read(U.client1)).rows[0].instructions).toBe('Drink water');
    await superQuery(db, `update public.meal_plan_templates set document = $2::jsonb where id = $1`, [template, JSON.stringify({ instructions: '  ' })]);
    expect((await read(U.client1)).rows[0].instructions).toBeNull();
  });

  it('the one-time link joins a plan copied earlier to the one template with exactly its foods, and not to two', async () => {
    const backfill = /-- backfill:start([\s\S]*?)-- backfill:end/.exec(readFileSync(MIGRATION, 'utf8'))![1];
    const doc = (grams: number[]) =>
      JSON.stringify({ instructions: 'Old plan notes', mainMenu: [{ name: 'Lunch', foods: grams.map((amount) => ({ foodId: chicken, amount, unit: 'g' })) }] });
    // Client 2's plan has one chicken line. A template with one chicken line matches; one with two does not.
    const one = (await superQuery<{ id: string }>(db, `insert into public.meal_plan_templates (account_id, name, plan_type, document) values ($1, 'One', 'food', $2::jsonb) returning id`, [ACCOUNT.a, doc([120])]))[0].id;
    await superQuery(db, `insert into public.meal_plan_templates (account_id, name, plan_type, document) values ($1, 'Two', 'food', $2::jsonb)`, [ACCOUNT.a, doc([120, 80])]);
    await db.exec(backfill);
    expect((await read(U.client2)).rows).toEqual([{ name: 'One', instructions: 'Old plan notes' }]);

    // A second template with the same foods makes the match ambiguous: an unlinked plan stays unlinked.
    await superQuery(db, `update public.nutrition_plans set template_id = null where client_id = $1`, [CLIENT.c2]);
    await superQuery(db, `insert into public.meal_plan_templates (account_id, name, plan_type, document) values ($1, 'One again', 'food', $2::jsonb)`, [ACCOUNT.a, doc([100])]);
    await db.exec(backfill);
    expect((await read(U.client2)).rows).toHaveLength(0);
    await superQuery(db, 'delete from public.meal_plan_templates where id = $1', [one]);
  });

  it('a coach of another account cannot copy account A template to their client (denied)', async () => {
    const other = await superQuery<{ id: string }>(db, 'select id from public.clients where account_id = $1 limit 1', [ACCOUNT.b]);
    if (other.length === 0) return;
    const attempt = await assign(U.coachB, other[0].id, [{ name: 'Lunch', items: [{ food_id: chicken, grams: 100 }] }], template);
    expect(attempt.error).not.toBeNull();
  });

  it('deleting the template drops the link, and the client simply reads no instructions', async () => {
    await superQuery(db, 'delete from public.meal_plan_templates where id = $1', [template]);
    expect((await read(U.client1)).rows).toHaveLength(0);
  });
});
