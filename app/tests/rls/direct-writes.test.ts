import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { createDatabase, run, superQuery } from './harness';
import { ACCOUNT, ADULT_BIRTH_DATE, CLIENT, Fixture, U, seed } from './fixtures';

let db: PGlite;
let f: Fixture;

beforeAll(async () => {
  db = await createDatabase();
  f = await seed(db);
});

afterAll(async () => {
  await db?.close();
});

// Direct table writes (insert, update, delete) that the backlog's RLS matrix forbids.
// Each denial sits next to the allowed route for the same table: an RPC function, or an own-row policy.

describe('a client cannot write its own or another clients row directly (paired with the coach RPC)', () => {
  it('cannot update or delete another clients row (no rows change), or insert one', async () => {
    const update = await run(db, U.client1, 'update public.clients set name = $1 where id = $2', ['Hijacked', CLIENT.c2]);
    expect(update.affected).toBe(0);
    const del = await run(db, U.client1, 'delete from public.clients where id = $1', [CLIENT.c2]);
    expect(del.affected).toBe(0);
    const insert = await run(db, U.client1, 'insert into public.clients (account_id, name) values ($1, $2)', [ACCOUNT.a, 'Sneaky']);
    expect(insert.error).not.toBeNull();

    // Paired allowed check: the coach can add a client through add_client().
    const allowed = await run(db, U.coachA, 'select public.add_client($1, $2, null, $3, $4) as id', [ACCOUNT.a, 'Paired Seven', 'PQRS7777', ADULT_BIRTH_DATE]);
    expect(allowed.error).toBeNull();
  });

  it('cannot update or delete its own assignment, and cannot change its own client row', async () => {
    const assignment = await run(db, U.client1, 'delete from public.assignments where id = $1', [f.assignmentC1]);
    expect(assignment.affected).toBe(0);
    const self = await run(db, U.client1, 'update public.clients set account_id = $1 where id = $2', [ACCOUNT.b, CLIENT.c1]);
    expect(self.affected).toBe(0);
    // Paired allowed: the coach who owns the assignment can delete it.
    const allowed = await run(db, U.coachA, 'delete from public.assignments where id = $1', [f.assignmentDelete]);
    expect(allowed.affected).toBe(1);
  });
});

describe('a coach of account B cannot write account A directly (paired with the owner or coach of A)', () => {
  it('cannot insert a membership, an invite or a client into account A', async () => {
    const membership = await run(
      db,
      U.coachB,
      `insert into public.memberships (account_id, user_id, role, status) values ($1, $2, 'coach', 'active')`,
      [ACCOUNT.a, U.coachARemoved],
    );
    expect(membership.error).not.toBeNull();
    const invite = await run(
      db,
      U.coachB,
      `insert into public.coach_invites (account_id, token_hash, created_by, expires_at) values ($1, 'x', $2, now() + interval '1 day')`,
      [ACCOUNT.a, U.coachB],
    );
    expect(invite.error).not.toBeNull();
    const client = await run(db, U.coachB, `insert into public.clients (account_id, name) values ($1, 'Sneaky')`, [ACCOUNT.a]);
    expect(client.error).not.toBeNull();

    // Paired allowed: the owner of A creates an invite through the RPC.
    const allowed = await run(db, U.ownerA, 'select public.create_coach_invite($1, $2)', [ACCOUNT.a, 'paired-invite-token-01']);
    expect(allowed.error).toBeNull();
  });

  it('cannot update clients, workouts, set logs or assignments of A (no rows change); cannot insert check-ins or exercises into A', async () => {
    expect((await run(db, U.coachB, `update public.clients set name = 'x' where account_id = $1`, [ACCOUNT.a])).affected).toBe(0);
    expect((await run(db, U.coachB, `update public.workouts set name = 'x' where account_id = $1`, [ACCOUNT.a])).affected).toBe(0);
    expect((await run(db, U.coachB, `update public.set_logs set reps_done = 1 where account_id = $1`, [ACCOUNT.a])).affected).toBe(0);
    expect((await run(db, U.coachB, `delete from public.assignments where account_id = $1`, [ACCOUNT.a])).affected).toBe(0);

    const checkIn = await run(
      db,
      U.coachB,
      `insert into public.check_ins (account_id, client_id, week_start, weight, weight_unit, energy) values ($1, $2, '2026-10-05', 80, 'kg', 3)`,
      [ACCOUNT.a, CLIENT.c1],
    );
    expect(checkIn.error).not.toBeNull();
    const exercise = await run(db, U.coachB, `insert into public.exercises (account_id, name, muscle_group) values ($1, 'Cross', 'Core')`, [ACCOUNT.a]);
    expect(exercise.error).not.toBeNull();

    // Paired allowed: a coach of A can write A's own exercise, and the client's own check-in lands.
    expect((await run(db, U.coachA, `insert into public.exercises (account_id, name, muscle_group, created_by) values ($1, 'Own cross', 'Core', $2)`, [ACCOUNT.a, U.coachA])).error).toBeNull();
    expect((await run(db, U.client1, `insert into public.check_ins (account_id, client_id, week_start, weight, weight_unit, energy) values ($1, $2, '2026-10-05', 80, 'kg', 3)`, [ACCOUNT.a, CLIENT.c1])).error).toBeNull();
  });

  it('the owner row is unchanged after every attempt above', async () => {
    const owners = await superQuery<{ n: number }>(db, `select count(*)::int as n from public.memberships where account_id = $1 and role = 'owner' and status = 'active'`, [ACCOUNT.a]);
    expect(owners[0].n).toBe(1);
    const clients = await superQuery<{ n: number }>(db, `select count(*)::int as n from public.clients where account_id = $1 and name = 'Sneaky'`, [ACCOUNT.a]);
    expect(clients[0].n).toBe(0);
  });
});
