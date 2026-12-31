import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { ACCOUNT, CLIENT, U, seed } from './fixtures';
import { MIGRATIONS_DIR, asSuperuser, createDatabase, run, superQuery } from './harness';

// Read-only history from the import (20261119110000_import_history.sql): meal plans, nutrition logs and workout logs.
// The same rules as programs: coach-only RLS, and a row can be changed only through its own import batch.

const MIGRATIONS = ['20261119100000_import_schema.sql', '20261119110000_import_history.sql'];
const HISTORY_TABLES = ['meal_plans', 'meal_plan_meals', 'meal_plan_items', 'nutrition_logs', 'workout_logs'];

let db: PGlite;
const fx: Record<string, string> = {};

async function one(sql: string, params: unknown[] = []): Promise<string> {
  return (await superQuery<{ id: string }>(db, sql, params))[0].id;
}

// Sets the import variable for one transaction, as the importer does, then runs the statement as the coach.
async function asImporter(batch: string, sql: string, params: unknown[] = []): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: U.coachA, role: 'authenticated' })]);
    await tx.exec('set local role authenticated');
    await tx.query("select set_config('app.import_batch', $1, true)", [batch]);
    await tx.query(sql, params);
  });
}

beforeAll(async () => {
  db = await createDatabase();
  for (const file of MIGRATIONS) {
    await asSuperuser(db);
    await db.exec(readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8'));
  }
  await seed(db);

  fx.batch = await one(
    `insert into public.import_batches (account_id, created_by, source, status, applied_at) values ($1, $2, 'history-test', 'applied', now()) returning id`,
    [ACCOUNT.a, U.coachA],
  );
  fx.plan = await one(
    `insert into public.meal_plans (account_id, client_id, name, starts_on, read_only, import_batch_id)
     values ($1, $2, 'Old plan', '2026-09-01', true, $3) returning id`,
    [ACCOUNT.a, CLIENT.c1, fx.batch],
  );
  fx.meal = await one(
    `insert into public.meal_plan_meals (account_id, plan_id, position, name) values ($1, $2, 0, 'Breakfast') returning id`,
    [ACCOUNT.a, fx.plan],
  );
  fx.item = await one(
    `insert into public.meal_plan_items (account_id, plan_id, meal_id, position, food_name, grams)
     values ($1, $2, $3, 0, 'Greek yogurt, plain', 200) returning id`,
    [ACCOUNT.a, fx.plan, fx.meal],
  );
  fx.nutritionLog = await one(
    `insert into public.nutrition_logs (account_id, client_id, log_date, food_name, grams, read_only, import_batch_id)
     values ($1, $2, '2026-09-02', 'Rolled oats, dry', 50, true, $3) returning id`,
    [ACCOUNT.a, CLIENT.c1, fx.batch],
  );
  fx.workoutLog = await one(
    `insert into public.workout_logs (account_id, client_id, performed_on, exercise_name, set_number, reps_done, weight, weight_unit, read_only, import_batch_id)
     values ($1, $2, '2026-09-02', 'Bench press', 1, 8, 60, 'kg', true, $3) returning id`,
    [ACCOUNT.a, CLIENT.c1, fx.batch],
  );
  fx.freePlan = await one(
    `insert into public.meal_plans (account_id, client_id, name, starts_on, read_only) values ($1, $2, 'Free plan', '2026-09-01', false) returning id`,
    [ACCOUNT.a, CLIENT.c1],
  );
});

afterAll(async () => {
  await db?.close();
});

describe('the five history tables are coach-only', () => {
  it('a coach of account A reads its own history (allowed); a coach of account B reads none (denied)', async () => {
    for (const table of HISTORY_TABLES) {
      const own = await run(db, U.coachA, `select id from public.${table} where account_id = $1`, [ACCOUNT.a]);
      expect(own.rows.length, table).toBeGreaterThan(0);
      const other = await run(db, U.coachB, `select id from public.${table} where account_id = $1`, [ACCOUNT.a]);
      expect(other.rows, table).toHaveLength(0);
    }
  });

  it('a client reads none of it, even its own (denied), and anon has no grant (denied)', async () => {
    for (const table of HISTORY_TABLES) {
      const client = await run(db, U.client1, `select id from public.${table}`);
      expect(client.error, table).toBeNull();
      expect(client.rows, table).toHaveLength(0);
      const anon = await run(db, null, `select id from public.${table}`);
      expect(anon.error, table).toContain('permission denied');
    }
  });

  it('a coach of account B cannot insert into account A (denied by RLS)', async () => {
    const result = await run(
      db,
      U.coachB,
      `insert into public.nutrition_logs (account_id, client_id, log_date, food_name, grams) values ($1, $2, '2026-09-03', 'Egg', 60)`,
      [ACCOUNT.a, CLIENT.c1],
    );
    expect(result.error).toContain('row-level security');
  });
});

describe('a read-only row is refused for the coach, and changed only through its own batch', () => {
  it('the coach cannot update or delete a read-only meal plan, meal or item, or a log (refused: read_only_history)', async () => {
    const plan = await run(db, U.coachA, 'update public.meal_plans set name = $2 where id = $1', [fx.plan, 'Changed']);
    expect(plan.error).toContain('read_only_history');
    const planDelete = await run(db, U.coachA, 'delete from public.meal_plans where id = $1', [fx.plan]);
    expect(planDelete.error).toContain('read_only_history');
    const meal = await run(db, U.coachA, 'update public.meal_plan_meals set name = $2 where id = $1', [fx.meal, 'Brunch']);
    expect(meal.error).toContain('read_only_history');
    const item = await run(db, U.coachA, 'delete from public.meal_plan_items where id = $1', [fx.item]);
    expect(item.error).toContain('read_only_history');
    const log = await run(db, U.coachA, 'update public.nutrition_logs set grams = 99 where id = $1', [fx.nutritionLog]);
    expect(log.error).toContain('read_only_history');
    const workout = await run(db, U.coachA, 'delete from public.workout_logs where id = $1', [fx.workoutLog]);
    expect(workout.error).toContain('read_only_history');
    expect(await superQuery<{ name: string }>(db, 'select name from public.meal_plans where id = $1', [fx.plan])).toEqual([{ name: 'Old plan' }]);
  });

  it('the same update goes through inside a transaction that sets app.import_batch to the row\'s own batch', async () => {
    await asImporter(fx.batch, 'update public.meal_plans set name = $2 where id = $1', [fx.plan, 'Old plan (re-run)']);
    await asImporter(fx.batch, 'update public.workout_logs set reps_done = 10 where id = $1', [fx.workoutLog]);
    await asImporter(fx.batch, 'update public.meal_plan_items set grams = 250 where id = $1', [fx.item]);
    expect(await superQuery<{ name: string }>(db, 'select name from public.meal_plans where id = $1', [fx.plan])).toEqual([{ name: 'Old plan (re-run)' }]);
    expect(await superQuery<{ reps_done: number }>(db, 'select reps_done from public.workout_logs where id = $1', [fx.workoutLog])).toEqual([{ reps_done: 10 }]);
    expect(await superQuery<{ grams: string }>(db, 'select grams from public.meal_plan_items where id = $1', [fx.item])).toEqual([{ grams: '250.0' }]);
  });

  it('a different batch id does not unlock a row (refused, and nothing changes)', async () => {
    const other = await one(
      `insert into public.import_batches (account_id, created_by, source, status) values ($1, $2, 'other', 'applied') returning id`,
      [ACCOUNT.a, U.coachA],
    );
    await expect(asImporter(other, 'update public.nutrition_logs set grams = 1 where id = $1', [fx.nutritionLog])).rejects.toThrow(
      'read_only_history',
    );
    expect(await superQuery<{ grams: string }>(db, 'select grams from public.nutrition_logs where id = $1', [fx.nutritionLog])).toEqual([
      { grams: '50.0' },
    ]);
  });

  it('a plan that is not read-only can be edited by the coach (allowed)', async () => {
    const edit = await run(db, U.coachA, 'update public.meal_plans set name = $2 where id = $1 returning id', [fx.freePlan, 'Free plan (edited)']);
    expect(edit.error).toBeNull();
    expect(edit.affected).toBe(1);
  });

  it('deleting the client removes the history by cascade (allowed), and the library rows are not touched', async () => {
    const clientRow = await one(
      `insert into public.clients (account_id, name, status) values ($1, 'History Leaver', 'invited') returning id`,
      [ACCOUNT.a],
    );
    const plan = await one(
      `insert into public.meal_plans (account_id, client_id, name, starts_on) values ($1, $2, 'Gone plan', '2026-09-01') returning id`,
      [ACCOUNT.a, clientRow],
    );
    const meal = await one(`insert into public.meal_plan_meals (account_id, plan_id, position, name) values ($1, $2, 0, 'Lunch') returning id`, [ACCOUNT.a, plan]);
    await one(
      `insert into public.meal_plan_items (account_id, plan_id, meal_id, position, food_name, grams) values ($1, $2, $3, 0, 'Rice', 100) returning id`,
      [ACCOUNT.a, plan, meal],
    );
    await one(
      `insert into public.workout_logs (account_id, client_id, performed_on, exercise_name, set_number) values ($1, $2, '2026-09-02', 'Squat', 1) returning id`,
      [ACCOUNT.a, clientRow],
    );
    await asSuperuser(db);
    await db.query('delete from public.clients where id = $1', [clientRow]);
    expect(await superQuery<{ n: number }>(db, 'select count(*)::int as n from public.meal_plans where client_id = $1', [clientRow])).toEqual([{ n: 0 }]);
    expect(await superQuery<{ n: number }>(db, 'select count(*)::int as n from public.meal_plan_items where plan_id = $1', [plan])).toEqual([{ n: 0 }]);
    expect(await superQuery<{ n: number }>(db, 'select count(*)::int as n from public.workout_logs where client_id = $1', [clientRow])).toEqual([{ n: 0 }]);
  });
});

describe('the batch log accepts the widened table list', () => {
  it('a log row for supplements or exercises is accepted, and a table outside the list is refused', async () => {
    const accepted = await superQuery<{ id: string }>(
      db,
      `insert into public.import_batch_rows (account_id, batch_id, table_name, record_id, action) values ($1, $2, 'supplements', $3, 'created') returning id`,
      [ACCOUNT.a, fx.batch, fx.batch],
    );
    expect(accepted).toHaveLength(1);
    await asSuperuser(db);
    await expect(
      db.query(
        `insert into public.import_batch_rows (account_id, batch_id, table_name, record_id, action) values ($1, $2, 'accounts', $3, 'created')`,
        [ACCOUNT.a, fx.batch, fx.batch],
      ),
    ).rejects.toThrow();
  });
});
