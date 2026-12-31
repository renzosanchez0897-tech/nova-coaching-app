import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { ACCOUNT, CLIENT, U, seed } from './fixtures';
import { MIGRATIONS_DIR, asSuperuser, createDatabase, run, superQuery } from './harness';

// The import identifiers on clients (20261119160000_hide_import_ids.sql), on PGlite: the owner reads the matching index
// through import_match_index(); a team coach, another account, a linked client and anon do not; and no session reads the
// three columns directly. The other client columns stay readable. Invented fixtures only.

const MIGRATIONS = [
  '20261118110000_supplements_habits.sql',
  '20261118120000_privacy_supplements_habits.sql',
  '20261118130000_supplements_habits_fixes.sql',
  '20261119100000_import_schema.sql',
  '20261119110000_import_history.sql',
  '20261119120000_import_apply.sql',
  '20261119130000_import_media.sql',
  '20261119140000_import_extensions.sql',
  '20261119150000_client_settings.sql',
  '20261119160000_hide_import_ids.sql',
  '20261119180000_food_aliases.sql',
];

const IMPORT_COLUMNS = ['import_source', 'external_id', 'import_batch_id'];

let db: PGlite;

beforeAll(async () => {
  db = await createDatabase();
  for (const file of MIGRATIONS) {
    await asSuperuser(db);
    await db.exec(readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8'));
  }
  await seed(db);
  // Give the first client the import identifiers, as an import would, so the index has something to return.
  await superQuery(
    db,
    `update public.clients set import_source = 'hide-src', external_id = 'HIDE-1', import_batch_id = null where id = $1`,
    [CLIENT.c1],
  );
  await superQuery(db, `update public.clients set phase = 'paused', goal = 'Keep steady' where id = $1`, [CLIENT.c1]);
});

afterAll(async () => {
  await db?.close();
});

describe('the owner reads the matching index through import_match_index()', () => {
  it('the owner gets the clients with their import identifiers, and the other three lists', async () => {
    const result = await run<{ result: Record<string, Record<string, unknown>[]> }>(
      db,
      U.ownerA,
      'select public.import_match_index($1) as result',
      [ACCOUNT.a],
    );
    expect(result.error).toBeNull();
    const index = result.rows[0].result;
    const client = index.clients.find((row) => row.id === CLIENT.c1);
    expect(client).toMatchObject({ import_source: 'hide-src', external_id: 'HIDE-1', status: 'active' });
    expect(index.clients).toHaveLength(6);
    expect(Object.keys(index).sort()).toEqual(['clients', 'coach_notes', 'habit_answers', 'supplements']);
    expect(Array.isArray(index.supplements)).toBe(true);
    expect(Array.isArray(index.habit_answers)).toBe(true);
    expect(Array.isArray(index.coach_notes)).toBe(true);
  });

  it('a team coach is refused (not_allowed), as is a coach of another account and a linked client', async () => {
    for (const user of [U.coachA, U.coachB, U.client1]) {
      const result = await run(db, user, 'select public.import_match_index($1) as result', [ACCOUNT.a]);
      expect(result.error, user).toContain('not_allowed');
    }
  });

  it('anon cannot call it at all', async () => {
    const result = await run(db, null, 'select public.import_match_index($1) as result', [ACCOUNT.a]);
    expect(result.error).toContain('permission denied');
  });
});

describe('no session reads the three import identifiers on clients directly', () => {
  for (const column of IMPORT_COLUMNS) {
    it(`a linked client cannot select ${column}`, async () => {
      const result = await run(db, U.client1, `select ${column} from public.clients where id = $1`, [CLIENT.c1]);
      expect(result.error).toContain('permission denied');
    });

    it(`the team coach cannot select ${column}`, async () => {
      const result = await run(db, U.coachA, `select ${column} from public.clients where account_id = $1`, [ACCOUNT.a]);
      expect(result.error).toContain('permission denied');
    });

    it(`the owner cannot select ${column} directly either (the index is the way)`, async () => {
      const result = await run(db, U.ownerA, `select ${column} from public.clients where account_id = $1`, [ACCOUNT.a]);
      expect(result.error).toContain('permission denied');
    });
  }

  it('a select of every column, including the three, is refused for a linked client and for the owner', async () => {
    expect((await run(db, U.client1, 'select * from public.clients where id = $1', [CLIENT.c1])).error).toContain('permission denied');
    expect((await run(db, U.ownerA, 'select * from public.clients where account_id = $1', [ACCOUNT.a])).error).toContain('permission denied');
  });
});

describe('the other client columns stay readable', () => {
  it('a linked client reads its own phase, goal and name', async () => {
    const result = await run<{ phase: string; goal: string; name: string }>(
      db,
      U.client1,
      'select phase, goal, name from public.clients where id = $1',
      [CLIENT.c1],
    );
    expect(result.error).toBeNull();
    expect(result.rows).toEqual([{ phase: 'paused', goal: 'Keep steady', name: 'Client One' }]);
  });

  it('a linked client reads none of another client', async () => {
    const result = await run(db, U.client1, 'select phase from public.clients where id = $1', [CLIENT.c2]);
    expect(result.error).toBeNull();
    expect(result.rows).toEqual([]);
  });

  it('the team coach reads the ordinary columns of its account', async () => {
    const result = await run<{ name: string; status: string; phase: string | null }>(
      db,
      U.coachA,
      'select name, status, phase from public.clients where account_id = $1 and id = $2',
      [ACCOUNT.a, CLIENT.c1],
    );
    expect(result.error).toBeNull();
    expect(result.rows).toEqual([{ name: 'Client One', status: 'active', phase: 'paused' }]);
  });
});
