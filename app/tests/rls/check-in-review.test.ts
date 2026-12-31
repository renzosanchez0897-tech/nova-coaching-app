import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { createDatabaseWithLatest, run, superQuery } from './harness';
import { ACCOUNT, CLIENT, U, seed } from './fixtures';

// Review state on weekly check-ins. Clients can edit their own check-in, so the review columns must stay out of their reach.

let db: PGlite;
let checkIn: string; // account A, client 1, submitted by client 1

beforeAll(async () => {
  db = await createDatabaseWithLatest();
  await seed(db);
  const sent = await run<{ id: string }>(
    db,
    U.client1,
    `insert into public.check_ins (account_id, client_id, week_start, weight, weight_unit, energy)
     values ($1, $2, '2026-10-05', 82.4, 'kg', 4) returning id`,
    [ACCOUNT.a, CLIENT.c1],
  );
  expect(sent.error).toBeNull();
  checkIn = sent.rows[0].id;
});

afterAll(async () => {
  await db?.close();
});

describe('the coach marks a check-in reviewed', () => {
  it('the coach of account A marks it reviewed (allowed); the coach of account B cannot (denied)', async () => {
    const denied = await run(db, U.coachB, 'select public.mark_check_in_reviewed($1)', [checkIn]);
    expect(denied.error).not.toBeNull();

    const allowed = await run(db, U.coachA, 'select public.mark_check_in_reviewed($1)', [checkIn]);
    expect(allowed.error).toBeNull();

    const row = await superQuery<{ reviewed_at: string | null; reviewed_by: string | null }>(
      db,
      'select reviewed_at, reviewed_by from public.check_ins where id = $1',
      [checkIn],
    );
    expect(row[0].reviewed_at).not.toBeNull();
    expect(row[0].reviewed_by).toBe(U.coachA);
  });

  it('marking it again keeps the first review', async () => {
    const before = await superQuery<{ reviewed_at: string }>(db, 'select reviewed_at from public.check_ins where id = $1', [checkIn]);
    const again = await run(db, U.coachA, 'select public.mark_check_in_reviewed($1)', [checkIn]);
    expect(again.error).toBeNull();
    const after = await superQuery<{ reviewed_at: string }>(db, 'select reviewed_at from public.check_ins where id = $1', [checkIn]);
    expect(after[0].reviewed_at).toEqual(before[0].reviewed_at);
  });
});

describe('the review columns cannot be set by anyone else', () => {
  it('the client cannot mark their own check-in reviewed (denied)', async () => {
    const attempt = await run(db, U.client1, 'update public.check_ins set reviewed_at = now() where id = $1', [checkIn]);
    expect(attempt.error).not.toBeNull();
  });

  it('a coach cannot clear the review by a direct update (0 rows: coaches have no update policy on check-ins)', async () => {
    const attempt = await run(db, U.coachA, 'update public.check_ins set reviewed_at = null, reviewed_by = null where id = $1', [checkIn]);
    expect(attempt.affected).toBe(0);
    const row = await superQuery<{ reviewed_at: string | null }>(db, 'select reviewed_at from public.check_ins where id = $1', [checkIn]);
    expect(row[0].reviewed_at).not.toBeNull();
  });

  it('the client still edits the other fields of their own check-in (allowed)', async () => {
    const edit = await run(db, U.client1, 'update public.check_ins set energy = 3 where id = $1', [checkIn]);
    expect(edit.error).toBeNull();
    expect(edit.affected).toBe(1);
  });
});
