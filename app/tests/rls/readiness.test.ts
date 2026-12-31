import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ACCOUNT, U, seed } from './fixtures';
import { createDatabase, MIGRATIONS_DIR, run } from './harness';

// account_settings on PGlite: the owner writes it, the account's coaches read it, and nobody else reads or writes it.
// A coach on the team gets no write; another account's owner gets nothing; a client of the account gets nothing.

let db: PGlite;

beforeAll(async () => {
  // The default database stops before the library swap; this file needs only the account tables and the helpers, and
  // then the readiness migration itself.
  db = await createDatabase();
  await db.exec(readFileSync(path.join(MIGRATIONS_DIR, '20261119200000_readiness.sql'), 'utf8'));
  await seed(db);
});

afterAll(async () => {
  await db?.close();
});

describe('account_settings: the owner writes, the account reads', () => {
  it('the owner creates the settings row and changes it', async () => {
    const insert = await run(db, U.ownerA, "insert into public.account_settings (account_id, app_name) values ($1, 'Coach Co')", [ACCOUNT.a]);
    expect(insert.error).toBeNull();
    const update = await run(db, U.ownerA, "update public.account_settings set welcome_message = 'Hello' where account_id = $1", [ACCOUNT.a]);
    expect(update.error).toBeNull();
    expect(update.affected).toBe(1);
  });

  it('a coach on the team reads the settings', async () => {
    const read = await run<{ app_name: string }>(db, U.coachA, 'select app_name from public.account_settings where account_id = $1', [ACCOUNT.a]);
    expect(read.error).toBeNull();
    expect(read.rows).toEqual([{ app_name: 'Coach Co' }]);
  });

  it('a coach on the team cannot change the settings', async () => {
    const update = await run(db, U.coachA, "update public.account_settings set app_name = 'Changed by coach' where account_id = $1", [ACCOUNT.a]);
    expect(update.error).toBeNull();
    expect(update.affected).toBe(0);
    const insert = await run(db, U.coachA, "insert into public.account_settings (account_id, app_name) values ($1, 'x')", [ACCOUNT.b]);
    expect(insert.error).not.toBeNull();
  });

  it('the owner of another account reads and changes none of these settings', async () => {
    const read = await run(db, U.ownerB, 'select app_name from public.account_settings where account_id = $1', [ACCOUNT.a]);
    expect(read.rows).toEqual([]);
    const update = await run(db, U.ownerB, "update public.account_settings set app_name = 'Not mine' where account_id = $1", [ACCOUNT.a]);
    expect(update.affected).toBe(0);
  });

  it('a client of the account reads none of the settings', async () => {
    const read = await run(db, U.client1, 'select app_name from public.account_settings where account_id = $1', [ACCOUNT.a]);
    expect(read.rows).toEqual([]);
  });

  it('a signed-out visitor reads and writes nothing', async () => {
    const read = await run(db, null, 'select app_name from public.account_settings');
    expect(read.rows).toEqual([]);
    const write = await run(db, null, "insert into public.account_settings (account_id, app_name) values ($1, 'x')", [ACCOUNT.b]);
    expect(write.error).not.toBeNull();
  });

  it('a settings row cannot be deleted by anyone, since no delete is granted', async () => {
    const remove = await run(db, U.ownerA, 'delete from public.account_settings where account_id = $1', [ACCOUNT.a]);
    expect(remove.error).not.toBeNull();
  });
});
