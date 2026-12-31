import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { createDatabase, run, superQuery } from './harness';
import { ACCOUNT, CLIENT, Fixture, TOKEN, U, seed } from './fixtures';

let db: PGlite;
let f: Fixture;

beforeAll(async () => {
  db = await createDatabase();
  f = await seed(db);
});

afterAll(async () => {
  await db?.close();
});

// A coach of account B reads and writes nothing in account A. Each denied check sits next to an allowed one for account A's coach.
describe('coach of account B cannot read or write account A (paired with coach of A)', () => {
  it('cannot read account A; the coach of A can', async () => {
    expect((await run(db, U.coachB, 'select id from public.accounts where id = $1', [ACCOUNT.a])).rows).toHaveLength(0);
    expect((await run(db, U.coachA, 'select id from public.accounts where id = $1', [ACCOUNT.a])).rows).toHaveLength(1);
  });

  it('cannot read clients of A; the coach of A can', async () => {
    expect((await run(db, U.coachB, 'select id from public.clients where account_id = $1', [ACCOUNT.a])).rows).toHaveLength(0);
    expect((await run(db, U.coachA, 'select id from public.clients where account_id = $1', [ACCOUNT.a])).rows.length).toBeGreaterThanOrEqual(2);
  });

  it('cannot read exercises added by account A; the coach of A can', async () => {
    expect((await run(db, U.coachB, 'select id from public.exercises where id = $1', [f.exerciseA])).rows).toHaveLength(0);
    expect((await run(db, U.coachA, 'select id from public.exercises where id = $1', [f.exerciseA])).rows).toHaveLength(1);
  });

  it('cannot read workouts or workout rows of A; the coach of A can', async () => {
    expect((await run(db, U.coachB, 'select id from public.workouts where id = $1', [f.workoutA])).rows).toHaveLength(0);
    expect((await run(db, U.coachB, 'select id from public.workout_exercises where workout_id = $1', [f.workoutA])).rows).toHaveLength(0);
    expect((await run(db, U.coachA, 'select id from public.workouts where id = $1', [f.workoutA])).rows).toHaveLength(1);
  });

  it('cannot read assignments, assignment rows, set logs or check-ins of A; the coach of A can', async () => {
    expect((await run(db, U.coachB, 'select id from public.assignments where account_id = $1', [ACCOUNT.a])).rows).toHaveLength(0);
    expect((await run(db, U.coachB, 'select id from public.assignment_exercises where account_id = $1', [ACCOUNT.a])).rows).toHaveLength(0);
    expect((await run(db, U.coachB, 'select id from public.set_logs where account_id = $1', [ACCOUNT.a])).rows).toHaveLength(0);
    expect((await run(db, U.coachB, 'select id from public.check_ins where account_id = $1', [ACCOUNT.a])).rows).toHaveLength(0);

    expect((await run(db, U.coachA, 'select id from public.assignments where account_id = $1', [ACCOUNT.a])).rows.length).toBeGreaterThanOrEqual(2);
    expect((await run(db, U.coachA, 'select id from public.assignment_exercises where account_id = $1', [ACCOUNT.a])).rows.length).toBeGreaterThan(0);
    expect((await run(db, U.coachA, 'select id from public.set_logs where account_id = $1', [ACCOUNT.a])).rows.length).toBeGreaterThan(0);
    expect((await run(db, U.coachA, 'select id from public.check_ins where account_id = $1', [ACCOUNT.a])).rows.length).toBeGreaterThan(0);
  });

  it('cannot read memberships or coach invites of A; the coach of A can read memberships, and the owner can read invites', async () => {
    expect((await run(db, U.coachB, 'select id from public.memberships where account_id = $1', [ACCOUNT.a])).rows).toHaveLength(0);
    expect((await run(db, U.coachA, 'select id from public.memberships where account_id = $1', [ACCOUNT.a])).rows.length).toBeGreaterThan(1);
    expect((await run(db, U.coachB, 'select id from public.coach_invites where account_id = $1', [ACCOUNT.a])).rows).toHaveLength(0);
    expect((await run(db, U.ownerA, 'select id from public.coach_invites where account_id = $1', [ACCOUNT.a])).rows.length).toBeGreaterThan(0);
  });

  it('cannot change an exercise of A (no rows change); the coach of A can', async () => {
    const denied = await run(db, U.coachB, "update public.exercises set cue = 'hacked' where id = $1", [f.exerciseA]);
    expect(denied.affected).toBe(0);
    const allowed = await run(db, U.coachA, "update public.exercises set cue = 'Keep elbows still.' where id = $1", [f.exerciseA]);
    expect(allowed.error).toBeNull();
    expect(allowed.affected).toBe(1);
  });

  it('cannot assign a workout of B to a client of A, nor a workout of A to a client of B; each coach can assign within its own account', async () => {
    const crossClient = await run(db, U.coachB, 'select public.assign_workout($1, $2, $3::date)', [CLIENT.c1, f.workoutB, '2026-11-12']);
    expect(crossClient.error).toContain('not_found');
    const crossWorkout = await run(db, U.coachB, 'select public.assign_workout($1, $2, $3::date)', [CLIENT.cB, f.workoutA, '2026-11-12']);
    expect(crossWorkout.error).toContain('not_found');

    const ownAccountB = await run(db, U.coachB, 'select public.assign_workout($1, $2, $3::date)', [CLIENT.cB, f.workoutB, '2026-11-12']);
    expect(ownAccountB.error).toBeNull();
    const ownAccountA = await run(db, U.coachA, 'select public.assign_workout($1, $2, $3::date)', [CLIENT.c1, f.workoutA, '2026-11-12']);
    expect(ownAccountA.error).toBeNull();
  });

  it('cannot save a workout into account A or change one of A; the coach of A can save', async () => {
    const intoA = await run(db, U.coachB, 'select public.save_workout($1, null, $2, null, $3::jsonb)', [
      ACCOUNT.a,
      'Sneaky',
      JSON.stringify([{ exercise_id: f.starterBench, sets: 2, reps: '5', rest_seconds: 60 }]),
    ]);
    expect(intoA.error).toContain('not_allowed');

    const changeA = await run(db, U.coachB, 'select public.save_workout($1, $2, $3, null, $4::jsonb)', [
      ACCOUNT.b,
      f.workoutA,
      'Renamed',
      JSON.stringify([{ exercise_id: f.starterBench, sets: 2, reps: '5', rest_seconds: 60 }]),
    ]);
    expect(changeA.error).toContain('not_found');

    const ownA = await run(db, U.coachA, 'select public.save_workout($1, null, $2, null, $3::jsonb)', [
      ACCOUNT.a,
      'Fresh A',
      JSON.stringify([{ exercise_id: f.starterBench, sets: 2, reps: '5', rest_seconds: 60 }]),
    ]);
    expect(ownA.error).toBeNull();
  });

  it('cannot rename account A (no rows change); the coach of A cannot rename it either, but the owner of A can', async () => {
    const other = await run(db, U.coachB, "update public.accounts set name = 'Hijacked' where id = $1", [ACCOUNT.a]);
    expect(other.affected).toBe(0);
    const sameAccountCoach = await run(db, U.coachA, "update public.accounts set name = 'Coach rename' where id = $1", [ACCOUNT.a]);
    expect(sameAccountCoach.affected).toBe(0);
    const owner = await run(db, U.ownerA, "update public.accounts set name = 'Account A' where id = $1 returning id", [ACCOUNT.a]);
    expect(owner.error).toBeNull();
    expect(owner.affected).toBe(1);
  });

  it('cannot delete an assignment of A (no rows change); the coach of A can', async () => {
    const other = await run(db, U.coachB, 'delete from public.assignments where id = $1', [f.assignmentC1]);
    expect(other.affected).toBe(0);
    expect((await superQuery(db, 'select id from public.assignments where id = $1', [f.assignmentC1]))).toHaveLength(1);

    const own = await run(db, U.coachA, 'delete from public.assignments where id = $1', [f.assignmentDelete]);
    expect(own.error).toBeNull();
    expect(own.affected).toBe(1);
    // The assignment's logged sets go with it.
    expect(await superQuery(db, 'select id from public.set_logs where assignment_exercise_id = $1', [f.aeDelete])).toHaveLength(0);
  });

  it('cannot read or change join codes of A from B (issue_join_code is not_found); the coach of A can issue one', async () => {
    const crossClient = await run(db, U.coachB, 'select public.issue_join_code($1, $2)', [CLIENT.c3, 'ZZZZ2222']);
    expect(crossClient.error).toContain('not_found');
    const ownCoach = await run(db, U.coachA, 'select public.issue_join_code($1, $2)', [CLIENT.c3, 'ZZZZ2222']);
    expect(ownCoach.error).toBeNull();
  });
});

describe('an anonymous user reads nothing (paired with a signed-in owner)', () => {
  it('reads zero rows from every public table', async () => {
    const tables = await superQuery<{ relname: string }>(
      db,
      `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r' order by c.relname`,
    );
    for (const { relname } of tables) {
      const result = await run(db, null, `select count(*)::int as n from public.${relname}`);
      expect(result.error, relname).toBeNull();
      expect(result.rows[0], relname).toEqual({ n: 0 });
    }
  });

  it('cannot read starter exercises or write anything; a signed-in owner reads account rows', async () => {
    expect((await run(db, null, 'select id from public.exercises where account_id is null')).rows).toHaveLength(0);
    const insert = await run(db, null, `insert into public.exercises (account_id, name, muscle_group) values ($1, 'X', 'Core')`, [ACCOUNT.a]);
    expect(insert.error).not.toBeNull();
    expect((await run(db, U.ownerA, 'select id from public.accounts')).rows.length).toBeGreaterThan(0);
  });
});

describe('a coach who is not the owner has fewer rights (paired with the owner)', () => {
  it('cannot create an invite; the owner can', async () => {
    const denied = await run(db, U.coachA, 'select public.create_coach_invite($1, $2)', [ACCOUNT.a, 'coach-made-token-0001']);
    expect(denied.error).toContain('not_allowed');
    const allowed = await run(db, U.ownerA, 'select public.create_coach_invite($1, $2)', [ACCOUNT.a, 'owner-made-token-000001']);
    expect(allowed.error).toBeNull();
  });

  it('cannot revoke an invite of A from B; the owner of A can', async () => {
    const invite = await superQuery<{ id: string }>(db, `select id from public.coach_invites where token_hash = public.hash_secret($1)`, [TOKEN.inviteA]);
    const crossOwner = await run(db, U.ownerB, 'select public.revoke_coach_invite($1)', [invite[0].id]);
    expect(crossOwner.error).toContain('not_found');
    const owner = await run(db, U.ownerA, 'select public.revoke_coach_invite($1)', [invite[0].id]);
    expect(owner.error).toBeNull();
  });

  it('cannot remove a coach; the owner can, and the removed coach loses access at once', async () => {
    const denied = await run(db, U.coachA, 'select public.remove_coach($1)', [f.membershipCoachARemoved]);
    expect(denied.error).toContain('not_allowed');
    const stillIn = await run(db, U.coachARemoved, 'select id from public.clients where account_id = $1', [ACCOUNT.a]);
    expect(stillIn.rows.length).toBeGreaterThan(0);

    const removed = await run(db, U.ownerA, 'select public.remove_coach($1)', [f.membershipCoachARemoved]);
    expect(removed.error).toBeNull();
    const after = await run(db, U.coachARemoved, 'select id from public.clients where account_id = $1', [ACCOUNT.a]);
    expect(after.rows).toHaveLength(0);
    const stillCoach = await run(db, U.coachA, 'select id from public.clients where account_id = $1', [ACCOUNT.a]);
    expect(stillCoach.rows.length).toBeGreaterThan(0);
  });

  it('cannot remove the owner; the owner cannot remove itself either', async () => {
    const removeOwner = await run(db, U.ownerA, 'select public.remove_coach($1)', [f.membershipOwnerA]);
    expect(removeOwner.error).toContain('owner_cannot_be_removed');
    const ownerStill = await run(db, U.ownerA, 'select id from public.accounts where id = $1', [ACCOUNT.a]);
    expect(ownerStill.rows).toHaveLength(1);
  });
});
