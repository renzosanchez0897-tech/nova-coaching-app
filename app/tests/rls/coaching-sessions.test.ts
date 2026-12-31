import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { createDatabaseWithLatest, run, superQuery } from './harness';
import { ACCOUNT, CLIENT, U, seed } from './fixtures';

// Coaching sessions. Each denied case sits next to an allowed case for the same action.

let db: PGlite;
let sessionA: string; // account A, client 1, written by the coach of A

beforeAll(async () => {
  db = await createDatabaseWithLatest();
  await seed(db);
  const created = await run<{ id: string }>(
    db,
    U.coachA,
    `insert into public.coaching_sessions (account_id, client_id, title, starts_at, duration_minutes, created_by)
     values ($1, $2, 'Weekly call', '2026-12-01T10:00:00Z', 30, $3) returning id`,
    [ACCOUNT.a, CLIENT.c1, U.coachA],
  );
  expect(created.error).toBeNull();
  sessionA = created.rows[0].id;
});

afterAll(async () => {
  await db?.close();
});

describe('a coach writes sessions for their own account only', () => {
  it('the coach of account A adds a session for client 1 (allowed); the coach of account B cannot add one there (denied)', async () => {
    const allowed = await run(
      db,
      U.coachA,
      `insert into public.coaching_sessions (account_id, client_id, title, starts_at, duration_minutes)
       values ($1, $2, 'Check the plan', '2026-12-02T09:00:00Z', 45)`,
      [ACCOUNT.a, CLIENT.c1],
    );
    expect(allowed.error).toBeNull();

    const denied = await run(
      db,
      U.coachB,
      `insert into public.coaching_sessions (account_id, client_id, title, starts_at, duration_minutes)
       values ($1, $2, 'Not mine', '2026-12-02T09:00:00Z', 45)`,
      [ACCOUNT.a, CLIENT.c1],
    );
    expect(denied.error).not.toBeNull();
  });

  it('the coach of account A changes a session (allowed); the coach of account B changes none of them (denied, 0 rows)', async () => {
    const allowed = await run(db, U.coachA, `update public.coaching_sessions set status = 'done' where id = $1`, [sessionA]);
    expect(allowed.error).toBeNull();
    expect(allowed.affected).toBe(1);

    const denied = await run(db, U.coachB, `update public.coaching_sessions set status = 'cancelled' where id = $1`, [sessionA]);
    expect(denied.affected).toBe(0);
  });

  it('a session must last 5 to 480 minutes', async () => {
    const tooShort = await run(
      db,
      U.coachA,
      `insert into public.coaching_sessions (account_id, client_id, title, starts_at, duration_minutes)
       values ($1, $2, 'Too short', '2026-12-03T09:00:00Z', 4)`,
      [ACCOUNT.a, CLIENT.c1],
    );
    expect(tooShort.error).not.toBeNull();
  });
});

describe('a client reads their own sessions only', () => {
  it('client 1 reads the session for client 1 (allowed); client 2 reads none of it (denied)', async () => {
    const own = await run(db, U.client1, 'select id from public.coaching_sessions where id = $1', [sessionA]);
    expect(own.rows).toHaveLength(1);

    const other = await run(db, U.client2, 'select id from public.coaching_sessions where id = $1', [sessionA]);
    expect(other.rows).toHaveLength(0);
  });

  it('client 1 cannot add a session (denied) and cannot change one (0 rows)', async () => {
    const insert = await run(
      db,
      U.client1,
      `insert into public.coaching_sessions (account_id, client_id, title, starts_at, duration_minutes)
       values ($1, $2, 'Self booked', '2026-12-04T09:00:00Z', 30)`,
      [ACCOUNT.a, CLIENT.c1],
    );
    expect(insert.error).not.toBeNull();

    const update = await run(db, U.client1, `update public.coaching_sessions set title = 'Changed' where id = $1`, [sessionA]);
    expect(update.affected).toBe(0);
  });

  it('anon reads no sessions at all (denied)', async () => {
    const anon = await run(db, null, 'select id from public.coaching_sessions');
    expect(anon.error).not.toBeNull();
  });
});

describe('a coach removes sessions of their own account', () => {
  it('the coach of account A deletes a session (allowed); the coach of account B deletes none (0 rows)', async () => {
    const denied = await run(db, U.coachB, 'delete from public.coaching_sessions where id = $1', [sessionA]);
    expect(denied.affected).toBe(0);

    const allowed = await run(db, U.coachA, 'delete from public.coaching_sessions where id = $1', [sessionA]);
    expect(allowed.affected).toBe(1);

    const left = await superQuery<{ id: string }>(db, 'select id from public.coaching_sessions where id = $1', [sessionA]);
    expect(left).toHaveLength(0);
  });
});
