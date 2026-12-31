import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { createDatabase, run, superQuery } from './harness';
import { ACCOUNT, CLIENT, U, seed } from './fixtures';

// U9 nutrition. Each denied case sits next to an allowed case for the same table, function or view.

let db: PGlite;
let chicken: string;
let rice: string;
let today: string;

const assignPlan = (user: string, clientId: string, meals: unknown[]) =>
  run<{ id: string }>(
    db,
    user,
    'select public.assign_nutrition_plan($1::uuid, $2::int, $3::numeric, $4::numeric, $5::numeric, $6::jsonb) as id',
    [clientId, 2000, 150, 200, 60, JSON.stringify(meals)],
  );

const logMeal = (user: string, date: string, items: unknown[]) =>
  run<{ id: string }>(db, user, 'select public.log_meal($1::date, $2::jsonb) as id', [date, JSON.stringify(items)]);

const totalsFor = (user: string, clientId: string, date: string) =>
  run<{ kcal: string; protein_g: string; carbs_g: string; fat_g: string }>(
    db,
    user,
    'select kcal, protein_g, carbs_g, fat_g from public.meal_log_day_totals where client_id = $1 and log_date = $2::date',
    [clientId, date],
  );

beforeAll(async () => {
  db = await createDatabase();
  await seed(db);
  chicken = (await superQuery<{ id: string }>(db, `select id from public.foods where source_id = 'seed-chicken-breast'`))[0].id;
  rice = (await superQuery<{ id: string }>(db, `select id from public.foods where source_id = 'seed-rice-white'`))[0].id;
  today = (await superQuery<{ d: string }>(db, 'select current_date::text as d'))[0].d;

  // Coach A gives client 1 and client 2 an active plan. Coach A is the only coach of account A that writes.
  const plan1 = await assignPlan(U.coachA, CLIENT.c1, [
    { name: 'Lunch', items: [{ food_id: chicken, grams: 150 }] },
    { name: 'Dinner', items: [{ food_id: rice, grams: 158 }] },
  ]);
  expect(plan1.error).toBeNull();
  const plan2 = await assignPlan(U.coachA, CLIENT.c2, [{ name: 'Breakfast', items: [{ food_id: rice, grams: 100 }] }]);
  expect(plan2.error).toBeNull();
});

afterAll(async () => {
  await db?.close();
});

describe('a coach of account B cannot read or edit account A\'s plan', () => {
  it('a coach of account A reads its client\'s plan and meals (allowed); a coach of account B reads none of it (denied)', async () => {
    const own = await run(db, U.coachA, 'select id from public.nutrition_plans where client_id = $1 and ended_at is null', [CLIENT.c1]);
    expect(own.rows).toHaveLength(1);
    const meals = await run(
      db,
      U.coachA,
      'select i.id from public.meal_items i join public.nutrition_meals m on m.id = i.meal_id join public.nutrition_plans p on p.id = m.plan_id where p.client_id = $1',
      [CLIENT.c1],
    );
    expect(meals.rows).toHaveLength(2);
    const plans = await run(db, U.coachB, 'select id from public.nutrition_plans where account_id = $1', [ACCOUNT.a]);
    expect(plans.rows).toHaveLength(0);
    const mealsB = await run(db, U.coachB, 'select id from public.nutrition_meals where account_id = $1', [ACCOUNT.a]);
    expect(mealsB.rows).toHaveLength(0);
    const itemsB = await run(db, U.coachB, 'select id from public.meal_items where account_id = $1', [ACCOUNT.a]);
    expect(itemsB.rows).toHaveLength(0);
  });

  it('a coach of account B cannot assign a plan to a client of account A (denied) or edit an existing plan (denied)', async () => {
    const assign = await assignPlan(U.coachB, CLIENT.c1, [{ name: 'Intruder', items: [] }]);
    expect(assign.error).toContain('not_allowed');
    const edit = await run(db, U.coachB, 'update public.nutrition_plans set kcal_target = 1 where client_id = $1', [CLIENT.c1]);
    expect(edit.error).not.toBeNull();
    const kcal = await superQuery<{ kcal_target: number }>(db, 'select kcal_target from public.nutrition_plans where client_id = $1 and ended_at is null', [CLIENT.c1]);
    expect(kcal).toEqual([{ kcal_target: 2000 }]);
  });
});

describe('a client reads only their own plan', () => {
  it('client 1 reads its own active plan (allowed); client 2 reads none of it (denied)', async () => {
    const own = await run(db, U.client1, 'select id from public.nutrition_plans where ended_at is null');
    expect(own.rows).toHaveLength(1);
    const other = await run(db, U.client2, 'select id from public.nutrition_plans where client_id = $1', [CLIENT.c1]);
    expect(other.rows).toHaveLength(0);
    const ownClient2 = await run(db, U.client2, 'select id from public.nutrition_plans where ended_at is null');
    expect(ownClient2.rows).toHaveLength(1);
  });

  it('client 1 reads its own meal items (allowed) and not client 2\'s (denied)', async () => {
    const own = await run(db, U.client1, 'select id from public.meal_items');
    expect(own.rows).toHaveLength(2);
    const otherItems = await run(db, U.client2, 'select i.id from public.meal_items i join public.nutrition_meals m on m.id = i.meal_id join public.nutrition_plans p on p.id = m.plan_id where p.client_id = $1', [CLIENT.c1]);
    expect(otherItems.rows).toHaveLength(0);
  });
});

describe('consent gate: a client logs meals only after consent, checked in the database', () => {
  it('client 1 cannot log before consent (denied)', async () => {
    const r = await logMeal(U.client1, today, [{ food_id: chicken, grams: 100 }]);
    expect(r.error).toContain('consent_required');
  });

  it('client 1 accepts consent through accept_consent, and then the same log is allowed', async () => {
    const accepted = await run(db, U.client1, 'select public.accept_consent($1) as id', ['draft-test-1']);
    expect(accepted.error).toBeNull();
    const logged = await logMeal(U.client1, today, [{ food_id: chicken, grams: 100 }]);
    expect(logged.error).toBeNull();
  });

  it('client 2 has a plan but no consent, so it cannot log (denied)', async () => {
    const r = await logMeal(U.client2, today, [{ food_id: rice, grams: 100 }]);
    expect(r.error).toContain('consent_required');
  });
});

describe('direct writes are refused: only the RPC functions write plans and logs', () => {
  it('client 1 cannot insert into meal_log_items, meal_logs or nutrition_plans directly (denied)', async () => {
    const items = await run(db, U.client1, 'insert into public.meal_log_items (account_id, log_id, food_id, grams) values ($1, gen_random_uuid(), $2, 50)', [ACCOUNT.a, chicken]);
    expect(items.error).not.toBeNull();
    const logs = await run(db, U.client1, 'insert into public.meal_logs (account_id, client_id, log_date) values ($1, $2, $3)', [ACCOUNT.a, CLIENT.c1, '2026-01-01']);
    expect(logs.error).not.toBeNull();
    const plans = await run(db, U.client1, 'insert into public.nutrition_plans (account_id, client_id, kcal_target, protein_target_g, carbs_target_g, fat_target_g) values ($1, $2, 1500, 100, 100, 50)', [ACCOUNT.a, CLIENT.c1]);
    expect(plans.error).not.toBeNull();
  });

  it('client 1 cannot write foods (insert, update and delete all denied); it can read all starter foods (allowed)', async () => {
    const insert = await run(db, U.client1, `insert into public.foods (source_id, name, kcal, protein_g, carbs_g, fat_g, fiber_g) values ('x', 'Sneaky', 1, 0, 0, 0, 0)`);
    expect(insert.error).not.toBeNull();
    const update = await run(db, U.client1, 'update public.foods set kcal = 0 where source_id = $1', ['seed-chicken-breast']);
    expect(update.error).not.toBeNull();
    const del = await run(db, U.client1, 'delete from public.foods where source_id = $1', ['seed-chicken-breast']);
    expect(del.error).not.toBeNull();
    const read = await run(db, U.client1, 'select id from public.foods');
    expect(read.rows).toHaveLength(47);
    const servings = await run(db, U.client1, 'select id from public.food_servings');
    expect(servings.rows).toHaveLength(20);
  });
});

describe('the known example: 100 g chicken breast is 165 kcal, and the day totals follow', () => {
  it('the logged day totals are 165 kcal, 31 g protein, 0 g carbs and 3.6 g fat (allowed for the client and her coach)', async () => {
    const client = await totalsFor(U.client1, CLIENT.c1, today);
    expect(client.error).toBeNull();
    expect(client.rows).toEqual([{ kcal: '165.0', protein_g: '31.0', carbs_g: '0.0', fat_g: '3.6' }]);
    const coach = await totalsFor(U.coachA, CLIENT.c1, today);
    expect(coach.rows).toEqual([{ kcal: '165.0', protein_g: '31.0', carbs_g: '0.0', fat_g: '3.6' }]);
  });

  it('a coach of account B and another client read none of these totals (denied)', async () => {
    expect((await totalsFor(U.coachB, CLIENT.c1, today)).rows).toHaveLength(0);
    expect((await totalsFor(U.client2, CLIENT.c1, today)).rows).toHaveLength(0);
  });

  it('logging again for the same day replaces that day\'s entries (200 g rice = 260 kcal)', async () => {
    const r = await logMeal(U.client1, today, [{ food_id: rice, grams: 200 }]);
    expect(r.error).toBeNull();
    const totals = await totalsFor(U.client1, CLIENT.c1, today);
    expect(totals.rows).toEqual([{ kcal: '260.0', protein_g: '5.4', carbs_g: '56.4', fat_g: '0.6' }]);
  });
});

describe('grams are checked: zero, negative and future days are refused, and a refused log leaves the day alone', () => {
  it('zero or negative grams are refused (denied); 100 g is accepted (allowed)', async () => {
    const zero = await logMeal(U.client1, today, [{ food_id: chicken, grams: 0 }]);
    expect(zero.error).toContain('invalid_grams');
    const negative = await logMeal(U.client1, today, [{ food_id: chicken, grams: -5 }]);
    expect(negative.error).toContain('invalid_grams');
    const ok = await logMeal(U.client1, today, [{ food_id: chicken, grams: 100 }]);
    expect(ok.error).toBeNull();
  });

  it('a refused log leaves the day\'s totals as they were, and a future day is refused', async () => {
    await logMeal(U.client1, today, [{ food_id: chicken, grams: 100 }]);
    const bad = await logMeal(U.client1, today, [{ food_id: rice, grams: 100 }, { food_id: chicken, grams: 0 }]);
    expect(bad.error).toContain('invalid_grams');
    const totals = await totalsFor(U.client1, CLIENT.c1, today);
    expect(totals.rows).toEqual([{ kcal: '165.0', protein_g: '31.0', carbs_g: '0.0', fat_g: '3.6' }]);
    const future = await superQuery<{ d: string }>(db, `select (current_date + 1)::text as d`);
    const later = await logMeal(U.client1, future[0].d, [{ food_id: chicken, grams: 100 }]);
    expect(later.error).toContain('invalid_input');
  });
});

describe('anonymous users read nothing from the nutrition tables', () => {
  it('anon reads no foods, plans, logs or totals (denied); a coach reads the plan (allowed)', async () => {
    for (const table of ['foods', 'nutrition_plans', 'meal_logs', 'meal_log_day_totals']) {
      const anon = await run(db, null, `select count(*)::int as n from public.${table}`);
      expect(anon.error, table).toBeNull();
      expect(anon.rows[0], table).toEqual({ n: 0 });
    }
    const coach = await run(db, U.coachA, 'select id from public.nutrition_plans where client_id = $1', [CLIENT.c1]);
    expect(coach.rows).toHaveLength(1);
  });
});
