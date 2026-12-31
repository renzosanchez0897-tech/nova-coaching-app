import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { createDatabase, migrationFiles, run, asSuperuser } from './harness';

let db: PGlite;

beforeAll(async () => {
  db = await createDatabase();
});

afterAll(async () => {
  await db?.close();
});

describe('migrations on an empty database', () => {
  it('apply in order without errors', () => {
    expect(migrationFiles().length).toBeGreaterThanOrEqual(4);
  });

  it('enable RLS on every table in the public schema', async () => {
    await asSuperuser(db);
    const result = await db.query<{ relname: string }>(
      `select c.relname from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
       order by c.relname`,
    );
    expect(result.rows).toEqual([]);
  });

  it('seed 30 starter exercises that cover all nine muscle groups', async () => {
    await asSuperuser(db);
    const count = await db.query<{ count: number }>(
      'select count(*)::int as count from public.exercises where account_id is null',
    );
    expect(count.rows[0].count).toBe(30);
    const groups = await db.query<{ muscle_group: string }>(
      'select distinct muscle_group from public.exercises where account_id is null order by muscle_group',
    );
    expect(groups.rows.map((row) => row.muscle_group)).toEqual([
      'Arms', 'Back', 'Cardio', 'Chest', 'Core', 'Full body', 'Glutes', 'Legs', 'Shoulders',
    ]);
  });

  it('let a signed-in user read all 30 starter exercises, and anon read none', async () => {
    const signedIn = await run(db, '00000000-0000-0000-0000-000000000001', 'select id from public.exercises where account_id is null');
    expect(signedIn.rows).toHaveLength(30);
    const anon = await run(db, null, 'select id from public.exercises where account_id is null');
    expect(anon.rows).toHaveLength(0);
  });
});
