import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { ACCOUNT, CLIENT, U, seed } from './fixtures';
import { MIGRATIONS_DIR, asSuperuser, createDatabase, run, superQuery } from './harness';

// Food aliases (20261119180000_food_aliases.sql), on PGlite. The owner adds and removes an alias; a team coach reads
// them and cannot change them; a client and another account read nothing. The copy resolves an alias, and still stops
// for a name with no alias. The imported history keeps food_id null. Invented fixtures only.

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

let db: PGlite;
const fx: Record<string, string> = {};

async function one(sql: string, params: unknown[] = []): Promise<string> {
  return (await superQuery<{ id: string }>(db, sql, params))[0].id;
}

const count = async (sql: string, params: unknown[] = []): Promise<number> =>
  (await superQuery<{ n: number }>(db, sql, params))[0].n;

type Result = Record<string, unknown>;

async function useMealPlan(user: string, plan: string, commit: boolean): Promise<{ error: string | null; result: Result | null }> {
  const outcome = await run<{ result: Result }>(db, user, 'select public.use_imported_meal_plan($1, $2, $3) as result', [plan, '2026-12-01', commit]);
  return { error: outcome.error, result: outcome.rows[0]?.result ?? null };
}

const insertAlias = (user: string | null, alias: string, food: string, createdBy: string | null = user) =>
  run(
    db,
    user,
    `insert into public.food_aliases (account_id, alias, food_id, created_by) values ($1, $2, $3, $4)`,
    [ACCOUNT.a, alias, food, createdBy],
  );

beforeAll(async () => {
  db = await createDatabase();
  for (const file of MIGRATIONS) {
    await asSuperuser(db);
    await db.exec(readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8'));
  }
  await seed(db);

  // The library foods the aliases point at, from the nutrition starter rows.
  fx.rice = await one(`select id from public.foods where source_id = 'seed-rice-white'`);
  fx.egg = await one(`select id from public.foods where source_id = 'seed-egg-white'`);

  await superQuery(
    db,
    `insert into public.nutrition_targets (account_id, client_id, starts_on, kcal, protein_g, carbs_g, fat_g)
     values ($1, $2, '2026-08-01', 2100, 150, 200, 60)`,
    [ACCOUNT.a, CLIENT.c1],
  );

  // The imported history: items that keep the names the import gave them. Their food_id is null, as the import leaves it.
  const planWith = async (name: string, items: { food: string; grams: number }[]) => {
    const plan = await one(
      `insert into public.meal_plans (account_id, client_id, name, starts_on, read_only) values ($1, $2, $3, '2026-09-01', true) returning id`,
      [ACCOUNT.a, CLIENT.c1, name],
    );
    const meal = await one(`insert into public.meal_plan_meals (account_id, plan_id, position, name) values ($1, $2, 0, 'Lunch') returning id`, [ACCOUNT.a, plan]);
    for (const [position, item] of items.entries()) {
      await superQuery(
        db,
        `insert into public.meal_plan_items (account_id, plan_id, meal_id, position, food_name, grams) values ($1, $2, $3, $4, $5, $6)`,
        [ACCOUNT.a, plan, meal, position, item.food, item.grams],
      );
    }
    return plan;
  };
  fx.history = await planWith('Alias history', [
    { food: 'Cooked rice', grams: 150 },
    { food: 'Egg white', grams: 100 },
    { food: 'Mystery stew', grams: 200 },
  ]);
  fx.clean = await planWith('Alias clean', [
    { food: 'Cooked rice', grams: 150 },
    { food: 'Egg white', grams: 100 },
  ]);
  fx.stew = await planWith('Stew only', [{ food: 'Mystery stew', grams: 200 }]);
});

afterAll(async () => {
  await db?.close();
});

describe('before any alias exists', () => {
  it('the copy stops with a list of the names that have no match, and writes nothing', async () => {
    const outcome = await useMealPlan(U.ownerA, fx.clean, true);
    expect(outcome.result).toMatchObject({ ok: false, committed: false, reason: 'not_copyable', unmatched_foods: ['Cooked rice', 'Egg white'] });
    expect(await count(`select count(*)::int as n from public.nutrition_plans where client_id = $1`, [CLIENT.c1])).toBe(0);
  });
});

describe('the owner adds and removes an alias; nobody else does', () => {
  it('the owner inserts the two pilot aliases, and reads them back', async () => {
    expect((await insertAlias(U.ownerA, 'cooked rice', fx.rice)).error).toBeNull();
    expect((await insertAlias(U.ownerA, 'egg white', fx.egg)).error).toBeNull();
    expect(await count(`select count(*)::int as n from public.food_aliases where account_id = $1`, [ACCOUNT.a])).toBe(2);
  });

  it('the owner can delete an alias', async () => {
    expect((await insertAlias(U.ownerA, 'temporary name', fx.rice)).error).toBeNull();
    const removed = await run(db, U.ownerA, `delete from public.food_aliases where account_id = $1 and alias = 'temporary name'`, [ACCOUNT.a]);
    expect(removed.affected).toBe(1);
  });

  it('a team coach cannot insert an alias', async () => {
    const result = await insertAlias(U.coachA, 'coach try', fx.rice);
    expect(result.error).toContain('row-level security');
    expect(await count(`select count(*)::int as n from public.food_aliases where alias = 'coach try'`)).toBe(0);
  });

  it('a team coach can read the aliases of the account, and cannot delete one', async () => {
    const read = await run<{ n: number }>(db, U.coachA, `select count(*)::int as n from public.food_aliases where account_id = $1`, [ACCOUNT.a]);
    expect(read.rows[0].n).toBe(2);
    const removed = await run(db, U.coachA, `delete from public.food_aliases where account_id = $1`, [ACCOUNT.a]);
    expect(removed.affected).toBe(0);
  });

  it('a linked client reads none of the aliases', async () => {
    const read = await run<{ n: number }>(db, U.client1, `select count(*)::int as n from public.food_aliases where account_id = $1`, [ACCOUNT.a]);
    expect(read.error).toBeNull();
    expect(read.rows[0].n).toBe(0);
  });

  it('another account reads none, cannot insert into this one, and anon is refused', async () => {
    const other = await run<{ n: number }>(db, U.ownerB, `select count(*)::int as n from public.food_aliases where account_id = $1`, [ACCOUNT.a]);
    expect(other.rows[0].n).toBe(0);
    expect((await insertAlias(U.ownerB, 'other account', fx.rice)).error).toContain('row-level security');
    const anon = await run(db, null, `select count(*)::int as n from public.food_aliases`);
    expect(anon.error).toContain('permission denied');
  });

  it('an alias must be lower case, trimmed, with single spaces (the import rule)', async () => {
    expect((await insertAlias(U.ownerA, 'Cooked Rice', fx.rice)).error).toContain('check constraint');
    expect((await insertAlias(U.ownerA, ' cooked rice ', fx.rice)).error).toContain('check constraint');
  });
});

describe('an alias resolves a name at copy time, and the history is not changed', () => {
  it('the copy resolves "Cooked rice" and "Egg white" through the aliases, and sets the foods', async () => {
    const outcome = await useMealPlan(U.ownerA, fx.clean, true);
    expect(outcome.error).toBeNull();
    expect(outcome.result).toMatchObject({ ok: true, committed: true, foods_by_alias: 2 });
    const copied = await superQuery<{ food_id: string | null }>(
      db,
      `select mi.food_id from public.meal_items mi
       join public.nutrition_meals m on m.id = mi.meal_id
       join public.nutrition_plans np on np.id = m.plan_id
       where np.client_id = $1 and np.ended_at is null
       order by mi.position`,
      [CLIENT.c1],
    );
    expect(copied.map((row) => row.food_id)).toEqual([fx.rice, fx.egg]);
  });

  it('a name with no alias still stops the copy, even with the aliases in place', async () => {
    const outcome = await useMealPlan(U.ownerA, fx.stew, false);
    expect(outcome.result).toMatchObject({ ok: false, committed: false, reason: 'not_copyable', unmatched_foods: ['Mystery stew'] });
  });

  it('the imported history rows keep food_id null: the alias is read at copy time, never written back', async () => {
    const rows = await superQuery<{ food_id: string | null }>(db, `select food_id from public.meal_plan_items where plan_id = $1 order by position`, [fx.history]);
    expect(rows).toEqual([{ food_id: null }, { food_id: null }, { food_id: null }]);
  });
});
