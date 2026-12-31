import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabaseWithLatest, run } from './harness';
import { ACCOUNT, CLIENT, U, seed } from './fixtures';

// Competitions: the coach of the account adds one for an athlete, grades it, and nobody else sees or changes it. The
// client does not see competitions yet.

let db: PGlite;
let meetId = '';

beforeAll(async () => {
  db = await createDatabaseWithLatest();
  await seed(db);
});

afterAll(async () => {
  await db?.close();
});

const add = (user: string | null, accountId: string, clientId: string, name: string, date: string) =>
  run<{ id: string }>(
    db,
    user,
    'insert into public.competitions (account_id, client_id, name, event_date) values ($1, $2, $3, $4) returning id',
    [accountId, clientId, name, date],
  );

describe('competitions', () => {
  it('the coach of the account adds a competition for an athlete of the account', async () => {
    const result = await add(U.coachA, ACCOUNT.a, CLIENT.c1, 'Open meet', '2026-12-10');
    expect(result.error).toBeNull();
    expect(result.rows).toHaveLength(1);
    meetId = result.rows[0].id;
  });

  it('the coach of the account reads it, and a coach of another account does not', async () => {
    const own = await run<{ name: string }>(db, U.coachA, 'select name from public.competitions');
    expect(own.rows.map((row) => row.name)).toEqual(['Open meet']);
    const other = await run(db, U.coachB, 'select id from public.competitions');
    expect(other.rows).toHaveLength(0);
  });

  it('the athlete does not see competitions', async () => {
    const result = await run(db, U.client1, 'select id from public.competitions');
    expect(result.rows).toHaveLength(0);
  });

  it('another coach cannot add a competition to this account', async () => {
    const result = await add(U.coachB, ACCOUNT.a, CLIENT.c1, 'Not mine', '2026-12-11');
    expect(result.error).not.toBeNull();
  });

  it('an athlete of another account cannot be given a competition here', async () => {
    const result = await add(U.coachA, ACCOUNT.a, CLIENT.cB, 'Wrong athlete', '2026-12-11');
    expect(result.error).not.toBeNull();
  });

  it('the coach grades it with a result and a grade, and the grade time is set with it', async () => {
    const result = await run(
      db,
      U.coachA,
      `update public.competitions set result = '2nd', grade = 8, graded_at = now() where id = $1`,
      [meetId],
    );
    expect(result.error).toBeNull();
    expect(result.affected).toBe(1);
    const check = await run<{ grade: number; graded: boolean }>(
      db,
      U.coachA,
      'select grade, graded_at is not null as graded from public.competitions where id = $1',
      [meetId],
    );
    expect(check.rows).toEqual([{ grade: 8, graded: true }]);
  });

  it('a grade without its time is refused, and so is a grade outside 1 to 10', async () => {
    const noTime = await run(db, U.coachA, 'update public.competitions set grade = 5, graded_at = null where id = $1', [meetId]);
    expect(noTime.error).not.toBeNull();
    const tooHigh = await run(db, U.coachA, 'update public.competitions set grade = 11, graded_at = now() where id = $1', [meetId]);
    expect(tooHigh.error).not.toBeNull();
  });

  it('clearing the grade clears its time too', async () => {
    const result = await run(
      db,
      U.coachA,
      'update public.competitions set grade = null, graded_at = null where id = $1',
      [meetId],
    );
    expect(result.error).toBeNull();
    expect(result.affected).toBe(1);
  });

  it('the athlete and another coach cannot change it', async () => {
    const athlete = await run(db, U.client1, 'update public.competitions set result = $2 where id = $1', [meetId, 'Hacked']);
    expect(athlete.affected).toBe(0);
    const other = await run(db, U.coachB, 'update public.competitions set result = $2 where id = $1', [meetId, 'Hacked']);
    expect(other.affected).toBe(0);
  });
});
