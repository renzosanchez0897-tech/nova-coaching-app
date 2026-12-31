import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { createDatabaseWithLatest, run, superQuery } from './harness';
import { ACCOUNT, CLIENT, U, seed } from './fixtures';

const MIGRATION = path.resolve(__dirname, '../../../supabase/migrations/20261216100000_nutrition_menus.sql');

// A client's plan keeps every menu of the template it was copied from ("Training days" and "Rest days"). The main menu's
// meals are menu_position 0 and its targets are on the plan; each alternate menu has a row in nutrition_menus and its own
// meals. A client reads their own menus and ticks foods on any of them; another client or another account reads nothing.

let db: PGlite;
let today: string;
let chicken: string;

type Item = { food_id: string; grams: number };
type Menu = { name: string; kcal_target: number; protein_g: number; carbs_g: number; fat_g: number; meals: { name: string; items: Item[] }[] };

const assign = (user: string, client: string, meals: unknown, menuName: string | null = null, alternates: unknown = []) =>
  run<{ id: string }>(
    db,
    user,
    'select public.assign_nutrition_plan($1::uuid, $2::int, $3::numeric, $4::numeric, $5::numeric, $6::jsonb, $7::uuid, $8::text, $9::jsonb) as id',
    [client, 1800, 130, 180, 55, JSON.stringify(meals), null, menuName, JSON.stringify(alternates)],
  );

const mainMenu = () => [{ name: 'Breakfast', items: [{ food_id: chicken, grams: 400 }] }];
const restDays = (): Menu => ({
  name: 'Rest days',
  kcal_target: 1884,
  protein_g: 150,
  carbs_g: 100,
  fat_g: 60,
  meals: [
    { name: 'Meal 1', items: [{ food_id: chicken, grams: 200 }] },
    { name: 'Meal 3', items: [{ food_id: chicken, grams: 100 }, { food_id: chicken, grams: 50 }] },
  ],
});

const currentPlanMenus = (clientId: string) =>
  superQuery<{ position: number; name: string; kcal_target: number; protein_target_g: number; carbs_target_g: number; fat_target_g: number }>(
    db,
    `select n.position, n.name, n.kcal_target, n.protein_target_g::float8 as protein_target_g, n.carbs_target_g::float8 as carbs_target_g,
            n.fat_target_g::float8 as fat_target_g
     from public.nutrition_menus n join public.nutrition_plans p on p.id = n.plan_id
     where p.client_id = $1 and p.ended_at is null order by n.position`,
    [clientId],
  );

const currentPlanMeals = (clientId: string) =>
  superQuery<{ menu_position: number; position: number; name: string }>(
    db,
    `select m.menu_position, m.position, m.name from public.nutrition_meals m join public.nutrition_plans p on p.id = m.plan_id
     where p.client_id = $1 and p.ended_at is null order by m.menu_position, m.position`,
    [clientId],
  );

beforeAll(async () => {
  db = await createDatabaseWithLatest();
  await seed(db);
  today = (await superQuery<{ d: string }>(db, 'select current_date::text as d'))[0].d;
  chicken = (await superQuery<{ id: string }>(db, `select id from public.foods where source_id = 'seed-chicken-breast'`))[0].id;
});

afterAll(async () => {
  await db?.close();
});

describe('copying a template with alternate menus', () => {
  it("the coach's copy writes every menu: the main menu's meals, then each alternate menu's own meals and targets", async () => {
    const result = await assign(U.coachA, CLIENT.c1, mainMenu(), 'Training days', [restDays()]);
    expect(result.error).toBeNull();

    expect(await currentPlanMenus(CLIENT.c1)).toEqual([
      { position: 1, name: 'Rest days', kcal_target: 1884, protein_target_g: 150, carbs_target_g: 100, fat_target_g: 60 },
    ]);
    expect(await currentPlanMeals(CLIENT.c1)).toEqual([
      { menu_position: 0, position: 0, name: 'Breakfast' },
      { menu_position: 1, position: 0, name: 'Meal 1' },
      { menu_position: 1, position: 1, name: 'Meal 3' },
    ]);
    const plan = await superQuery<{ menu_name: string }>(db, `select menu_name from public.nutrition_plans where client_id = $1 and ended_at is null`, [CLIENT.c1]);
    expect(plan[0].menu_name).toBe('Training days');
  });

  it('a client reads their own menus; another client and a coach of another account read none of them', async () => {
    const other: Menu = { ...restDays(), name: 'Refeed', meals: [{ name: 'Dinner', items: [{ food_id: chicken, grams: 600 }] }] };
    expect((await assign(U.coachA, CLIENT.c2, mainMenu(), 'Main menu', [other])).error).toBeNull();

    const own = await run<{ name: string }>(db, U.client1, 'select name from public.nutrition_menus order by position');
    expect(own.error).toBeNull();
    expect(own.rows.map((row) => row.name)).toEqual(['Rest days']);

    const otherClient = await run<{ name: string }>(db, U.client2, 'select name from public.nutrition_menus order by position');
    expect(otherClient.rows.map((row) => row.name)).toEqual(['Refeed']);

    const otherAccount = await run<{ name: string }>(db, U.coachB, 'select name from public.nutrition_menus');
    expect(otherAccount.error).toBeNull();
    expect(otherAccount.rows).toEqual([]);
  });

  it('a client ticks a food on the alternate menu (allowed); a client cannot tick another client\'s alternate menu (denied)', async () => {
    const rows = await superQuery<{ item: string }>(
      db,
      `select i.id as item from public.meal_items i join public.nutrition_meals m on m.id = i.meal_id
       join public.nutrition_plans p on p.id = m.plan_id
       where p.client_id = $1 and p.ended_at is null and m.menu_position = 1 and m.position = 0`,
      [CLIENT.c1],
    );
    const restMeal1Item = rows[0].item;

    const denied = await run(db, U.client2, 'select public.set_food_eaten($1::uuid, $2::date, true)', [restMeal1Item, today]);
    expect(denied.error).not.toBeNull();

    const allowed = await run<{ complete: boolean }>(db, U.client1, 'select public.set_food_eaten($1::uuid, $2::date, true) as complete', [restMeal1Item, today]);
    expect(allowed.error).toBeNull();
    expect(allowed.rows[0].complete).toBe(true);
    const ticked = await superQuery<{ n: number }>(db, 'select count(*)::int as n from public.meal_item_completions where meal_item_id = $1 and log_date = $2::date', [restMeal1Item, today]);
    expect(ticked[0].n).toBe(1);
  });

  it('a client cannot write a menu directly (denied)', async () => {
    const write = await run(
      db,
      U.client1,
      `insert into public.nutrition_menus (account_id, plan_id, position, name, kcal_target, protein_target_g, carbs_target_g, fat_target_g)
       select account_id, id, 2, 'Sneaky', 1500, 100, 100, 50 from public.nutrition_plans where client_id = $1 and ended_at is null`,
      [CLIENT.c1],
    );
    expect(write.error).not.toBeNull();
  });

  it('a template with one menu copies one menu: no alternate menus, and the main menu gets the default name', async () => {
    const result = await assign(U.coachA, CLIENT.c1, mainMenu());
    expect(result.error).toBeNull();
    expect(await currentPlanMenus(CLIENT.c1)).toEqual([]);
    expect((await currentPlanMeals(CLIENT.c1)).map((meal) => meal.menu_position)).toEqual([0]);
    const plan = await superQuery<{ menu_name: string }>(db, `select menu_name from public.nutrition_plans where client_id = $1 and ended_at is null`, [CLIENT.c1]);
    expect(plan[0].menu_name).toBe('Main menu');
  });

  it('refuses alternate menus the database cannot hold: no meals, too many menus, or a target out of range', async () => {
    const noMeals = await assign(U.coachA, CLIENT.c1, mainMenu(), 'Training days', [{ ...restDays(), meals: [] }]);
    expect(noMeals.error).toContain('invalid_input');

    const tooMany = await assign(U.coachA, CLIENT.c1, mainMenu(), 'Training days', Array.from({ length: 8 }, () => restDays()));
    expect(tooMany.error).toContain('invalid_input');

    const lowKcal = await assign(U.coachA, CLIENT.c1, mainMenu(), 'Training days', [{ ...restDays(), kcal_target: 100 }]);
    expect(lowKcal.error).not.toBeNull();

    // A refused copy ends nothing: the client still has exactly one current plan, the one copied before.
    const active = await superQuery<{ n: number }>(db, 'select count(*)::int as n from public.nutrition_plans where client_id = $1 and ended_at is null', [CLIENT.c1]);
    expect(active[0].n).toBe(1);
    expect((await currentPlanMeals(CLIENT.c1)).map((meal) => meal.name)).toEqual(['Breakfast']);
  });
});

// A database where plans were copied before this migration, then the migration runs on it. The copies were one menu each.
describe('the migration on plans copied before menus existed', () => {
  let before: PGlite;

  beforeAll(async () => {
    before = await createDatabaseWithLatest({ stopBefore: path.basename(MIGRATION) });
    await seed(before);
    const chickenId = (await superQuery<{ id: string }>(before, `select id from public.foods where source_id = 'seed-chicken-breast'`))[0].id;
    const templateId = (
      await superQuery<{ id: string }>(
        before,
        `insert into public.meal_plan_templates (account_id, name, plan_type, document) values ($1, 'Ana', 'food', '{}'::jsonb) returning id`,
        [ACCOUNT.a],
      )
    )[0].id;
    const meals = JSON.stringify([{ name: 'Breakfast', items: [{ food_id: chickenId, grams: 400 }] }]);

    const linked = await run(
      before,
      U.coachA,
      'select public.assign_nutrition_plan($1::uuid, $2::int, $3::numeric, $4::numeric, $5::numeric, $6::jsonb, $7::uuid) as id',
      [CLIENT.c1, 1800, 130, 180, 55, meals, templateId],
    );
    expect(linked.error).toBeNull();
    const unlinked = await run(
      before,
      U.coachA,
      'select public.assign_nutrition_plan($1::uuid, $2::int, $3::numeric, $4::numeric, $5::numeric, $6::jsonb) as id',
      [CLIENT.c2, 1800, 130, 180, 55, meals],
    );
    expect(unlinked.error).toBeNull();

    await before.exec(readFileSync(MIGRATION, 'utf8'));
  });

  afterAll(async () => {
    await before?.close();
  });

  it('names each plan after its template, or "Main menu" when it has none, and keeps every meal as the main menu', async () => {
    const plans = await superQuery<{ client_id: string; menu_name: string }>(before, 'select client_id, menu_name from public.nutrition_plans where ended_at is null');
    const names = Object.fromEntries(plans.map((plan) => [plan.client_id, plan.menu_name]));
    expect(names[CLIENT.c1]).toBe('Ana');
    expect(names[CLIENT.c2]).toBe('Main menu');

    const positions = await superQuery<{ menu_position: number }>(before, 'select distinct menu_position from public.nutrition_meals');
    expect(positions.map((row) => row.menu_position)).toEqual([0]);
  });

  it('a copy with the old six arguments still works after the migration, and writes one menu', async () => {
    const chickenId = (await superQuery<{ id: string }>(before, `select id from public.foods where source_id = 'seed-chicken-breast'`))[0].id;
    const result = await run(
      before,
      U.coachA,
      'select public.assign_nutrition_plan($1::uuid, $2::int, $3::numeric, $4::numeric, $5::numeric, $6::jsonb) as id',
      [CLIENT.c1, 1800, 130, 180, 55, JSON.stringify([{ name: 'Lunch', items: [{ food_id: chickenId, grams: 300 }] }])],
    );
    expect(result.error).toBeNull();
    const menus = await superQuery<{ n: number }>(before, 'select count(*)::int as n from public.nutrition_menus');
    expect(menus[0].n).toBe(0);
  });
});
