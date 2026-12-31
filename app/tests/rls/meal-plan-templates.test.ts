import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabaseWithLatest, run, superQuery } from './harness';
import { ACCOUNT, U, seed } from './fixtures';

// Meal plan templates and My Foods (20261211100000_meal_plan_templates.sql). A coach of an account reads, saves and deletes
// its templates and its own foods. A coach of another account and a client see none of them. Starter foods stay read-only.

let db: PGlite;

beforeAll(async () => {
  db = await createDatabaseWithLatest();
  await seed(db);
});

afterAll(async () => {
  await db?.close();
});

const EMPTY_DOCUMENT = '{"mainMenu": [], "alternateMenus": [], "targetMeals": null}';

function saveTemplate(user: string, name: string, overrides: { account?: string; by?: string; document?: string } = {}) {
  return run<{ id: string }>(
    db,
    user,
    `insert into public.meal_plan_templates (account_id, name, plan_type, document, created_by)
     values ($1, $2, 'food', $3::jsonb, $4) returning id`,
    [overrides.account ?? ACCOUNT.a, name, overrides.document ?? EMPTY_DOCUMENT, overrides.by ?? user],
  );
}

function addFood(user: string, name: string, overrides: { owner?: string; source?: string | null } = {}) {
  return run<{ id: string }>(
    db,
    user,
    `insert into public.foods (name, owner_account_id, source_id, created_by, category, kcal, protein_g, carbs_g, fat_g, fiber_g)
     values ($1, $2, $3, $4, 'Other', 120, 10, 5, 4, 1) returning id`,
    [name, overrides.owner === undefined ? ACCOUNT.a : overrides.owner, overrides.source ?? null, user],
  );
}

describe('a coach saves a meal plan template', () => {
  it('a coach of the account saves a template', async () => {
    const saved = await saveTemplate(U.coachA, 'Gut reset week');
    expect(saved.error).toBeNull();
    expect(saved.affected).toBe(1);
  });

  it('a coach cannot save a template under another account', async () => {
    const saved = await saveTemplate(U.coachA, 'Not mine', { account: ACCOUNT.b });
    expect(saved.error).not.toBeNull();
  });

  it('a coach cannot save a template in someone else’s name', async () => {
    const saved = await saveTemplate(U.coachA, 'Forged author', { by: U.coachB });
    expect(saved.error).not.toBeNull();
  });

  it('the document must be a JSON object, not a list', async () => {
    const saved = await saveTemplate(U.coachA, 'Wrong shape', { document: '[]' });
    expect(saved.error).not.toBeNull();
  });
});

describe('who can read a meal plan template', () => {
  let templateId = '';

  beforeAll(async () => {
    const saved = await saveTemplate(U.coachA, 'Readable only by the account');
    templateId = saved.rows[0].id;
  });

  it('the coach of the account reads it', async () => {
    const rows = await run<{ id: string }>(db, U.coachA, 'select id from public.meal_plan_templates where id = $1', [templateId]);
    expect(rows.rows).toHaveLength(1);
  });

  it('a coach of another account does not', async () => {
    const rows = await run<{ id: string }>(db, U.coachB, 'select id from public.meal_plan_templates where id = $1', [templateId]);
    expect(rows.rows).toHaveLength(0);
  });

  it('a client of the account does not', async () => {
    const rows = await run<{ id: string }>(db, U.client1, 'select id from public.meal_plan_templates where id = $1', [templateId]);
    expect(rows.rows).toHaveLength(0);
  });

  it('a coach of another account cannot change it', async () => {
    const changed = await run(db, U.coachB, "update public.meal_plan_templates set name = 'Hijacked' where id = $1", [templateId]);
    expect(changed.affected).toBe(0);
    const stored = await superQuery<{ name: string }>(db, 'select name from public.meal_plan_templates where id = $1', [templateId]);
    expect(stored[0].name).toBe('Readable only by the account');
  });

  it('the coach of the account can change and delete it', async () => {
    const changed = await run(db, U.coachA, "update public.meal_plan_templates set name = 'Renamed' where id = $1", [templateId]);
    expect(changed.affected).toBe(1);
    const deleted = await run(db, U.coachA, 'delete from public.meal_plan_templates where id = $1', [templateId]);
    expect(deleted.affected).toBe(1);
  });
});

describe('My Foods', () => {
  it('starter foods are readable by a signed-in coach, and all have a category', async () => {
    const starter = await run<{ id: string }>(db, U.coachA, 'select id from public.foods where owner_account_id is null');
    expect(starter.rows.length).toBeGreaterThanOrEqual(47);
    const uncategorised = await superQuery<{ id: string }>(
      db,
      'select id from public.foods where owner_account_id is null and category is null',
    );
    expect(uncategorised).toHaveLength(0);
  });

  it('a coach of the account adds a food of their own', async () => {
    const added = await addFood(U.coachA, 'House protein shake');
    expect(added.error).toBeNull();
    expect(added.affected).toBe(1);
  });

  it('a coach of another account cannot see that food', async () => {
    const rows = await run<{ id: string }>(db, U.coachB, "select id from public.foods where name = 'House protein shake'");
    expect(rows.rows).toHaveLength(0);
  });

  it('a coach of another account cannot change a food of this account', async () => {
    const changed = await run(db, U.coachB, "update public.foods set kcal = 1 where name = 'House protein shake'");
    expect(changed.affected).toBe(0);
  });

  it('a starter food cannot be changed by a coach', async () => {
    const changed = await run(db, U.coachA, "update public.foods set kcal = 1 where source_id = 'seed-egg'");
    expect(changed.affected).toBe(0);
  });

  it('a food cannot be both a starter food and a coach’s food', async () => {
    const added = await addFood(U.coachA, 'Both at once', { source: 'seed-both' });
    expect(added.error).not.toBeNull();
  });

  it('a coach cannot add a food under another account', async () => {
    const added = await addFood(U.coachA, 'Under another account', { owner: ACCOUNT.b });
    expect(added.error).not.toBeNull();
  });

  it('a coach cannot have two of their own foods with the same name', async () => {
    const again = await addFood(U.coachA, 'House protein shake');
    expect(again.error).not.toBeNull();
  });

  it('a coach adds an equivalent to their own food, but not to a starter food', async () => {
    const food = await addFood(U.coachA, 'Protein scoop, whey');
    const own = await run(
      db,
      U.coachA,
      "insert into public.food_servings (food_id, label, grams, is_default) values ($1, '1 scoop', 30, true)",
      [food.rows[0].id],
    );
    expect(own.error).toBeNull();

    const starter = await run(
      db,
      U.coachA,
      "insert into public.food_servings (food_id, label, grams) select id, '1 extra', 10 from public.foods where source_id = 'seed-egg'",
    );
    expect(starter.error).not.toBeNull();
    expect(starter.affected).toBe(0);
  });
});
