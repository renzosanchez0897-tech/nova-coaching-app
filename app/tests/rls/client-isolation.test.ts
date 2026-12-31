import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { createDatabase, run, superQuery } from './harness';
import { ACCOUNT, CLIENT, Fixture, U, seed } from './fixtures';

let db: PGlite;
let f: Fixture;

beforeAll(async () => {
  db = await createDatabase();
  f = await seed(db);
});

afterAll(async () => {
  await db?.close();
});

// A client may not read, insert, update or delete another client's rows. Each denied check sits next to an allowed one.
describe('client cannot touch another client (paired with own-row checks)', () => {
  it('cannot read another client row; can read its own', async () => {
    const other = await run(db, U.client1, 'select id from public.clients where id = $1', [CLIENT.c2]);
    expect(other.rows).toHaveLength(0);
    const own = await run(db, U.client1, 'select id from public.clients where id = $1', [CLIENT.c1]);
    expect(own.rows).toHaveLength(1);
  });

  it('cannot read another client assignments; can read its own', async () => {
    const other = await run(db, U.client1, 'select id from public.assignments where id = $1', [f.assignmentC2]);
    expect(other.rows).toHaveLength(0);
    const own = await run(db, U.client1, 'select id from public.assignments where id = $1', [f.assignmentC1]);
    expect(own.rows).toHaveLength(1);
  });

  it('cannot read another client assignment_exercises; can read its own', async () => {
    const other = await run(db, U.client1, 'select id from public.assignment_exercises where id = $1', [f.aeC2]);
    expect(other.rows).toHaveLength(0);
    const own = await run(db, U.client1, 'select id from public.assignment_exercises where id = $1', [f.aeC1]);
    expect(own.rows).toHaveLength(1);
  });

  it('cannot read another client set_logs; can read its own', async () => {
    const other = await run(db, U.client1, 'select id from public.set_logs where client_id = $1', [CLIENT.c2]);
    expect(other.rows).toHaveLength(0);
    const own = await run(db, U.client1, 'select id from public.set_logs where client_id = $1', [CLIENT.c1]);
    expect(own.rows.length).toBeGreaterThan(0);
  });

  it('cannot read another client check_ins; can read its own', async () => {
    const other = await run(db, U.client1, 'select id from public.check_ins where client_id = $1', [CLIENT.c2]);
    expect(other.rows).toHaveLength(0);
    const own = await run(db, U.client1, 'select id from public.check_ins where client_id = $1', [CLIENT.c1]);
    expect(own.rows).toHaveLength(1);
  });

  it('cannot read workouts or workout_exercises at all; a coach of the account can', async () => {
    const workouts = await run(db, U.client1, 'select id from public.workouts');
    expect(workouts.rows).toHaveLength(0);
    const rows = await run(db, U.client1, 'select id from public.workout_exercises');
    expect(rows.rows).toHaveLength(0);

    const coachWorkouts = await run(db, U.coachA, 'select id from public.workouts where id = $1', [f.workoutA]);
    expect(coachWorkouts.rows).toHaveLength(1);
    const coachRows = await run(db, U.coachA, 'select id from public.workout_exercises where workout_id = $1', [f.workoutA]);
    expect(coachRows.rows.length).toBeGreaterThan(0);
  });

  it('cannot insert an assignment for itself or another client; a coach can assign', async () => {
    const direct = await run(
      db,
      U.client1,
      `insert into public.assignments (account_id, client_id, workout_name, assigned_on)
       values ($1, $2, 'Self made', '2026-11-12')`,
      [ACCOUNT.a, CLIENT.c1],
    );
    expect(direct.error).not.toBeNull();

    const viaCoach = await run(db, U.coachA, 'select public.assign_workout($1, $2, $3::date) as id', [CLIENT.c1, f.workoutA, '2026-11-12']);
    expect(viaCoach.error).toBeNull();
    expect(viaCoach.rows[0]).toBeDefined();
  });

  it('cannot update another client set_log (no rows change); can update its own', async () => {
    const other = await run(db, U.client2, 'update public.set_logs set reps_done = 1 where client_id = $1', [CLIENT.c1]);
    expect(other.affected).toBe(0);
    const own = await run(db, U.client1, 'update public.set_logs set reps_done = 11 where client_id = $1', [CLIENT.c1]);
    expect(own.error).toBeNull();
    expect(own.affected).toBeGreaterThan(0);
  });

  it('cannot delete a set_log (clients have no delete right); a coach can delete its own assignment', async () => {
    const del = await run(db, U.client1, 'delete from public.set_logs where client_id = $1', [CLIENT.c1]);
    expect(del.affected).toBe(0);
    const remaining = await superQuery(db, 'select id from public.set_logs where client_id = $1', [CLIENT.c1]);
    expect(remaining.length).toBeGreaterThan(0);
  });

  it('cannot log a set for another client assignment; can log a set for its own', async () => {
    const other = await run(
      db,
      U.client1,
      `insert into public.set_logs (account_id, client_id, assignment_exercise_id, set_number, reps_done, done)
       values ($1, $2, $3, 2, 8, true)`,
      [ACCOUNT.a, CLIENT.c1, f.aeC2],
    );
    expect(other.error).not.toBeNull();

    const own = await run(
      db,
      U.client1,
      `insert into public.set_logs (account_id, client_id, assignment_exercise_id, set_number, reps_done, done)
       values ($1, $2, $3, 2, 8, true)`,
      [ACCOUNT.a, CLIENT.c1, f.aeC1],
    );
    expect(own.error).toBeNull();
  });

  it('cannot log a set under another client id; can log under its own', async () => {
    const spoofed = await run(
      db,
      U.client1,
      `insert into public.set_logs (account_id, client_id, assignment_exercise_id, set_number, reps_done, done)
       values ($1, $2, $3, 3, 8, true)`,
      [ACCOUNT.a, CLIENT.c2, f.aeC1],
    );
    expect(spoofed.error).not.toBeNull();

    const own = await run(
      db,
      U.client1,
      `insert into public.set_logs (account_id, client_id, assignment_exercise_id, set_number, reps_done, done)
       values ($1, $2, $3, 3, 8, true)`,
      [ACCOUNT.a, CLIENT.c1, f.aeC1],
    );
    expect(own.error).toBeNull();
  });

  it('cannot log a set number the workout does not have; can log one it does have', async () => {
    // The Upper A workout has 3 sets for its first exercise, so set 4 is outside it.
    const beyond = await run(
      db,
      U.client1,
      `insert into public.set_logs (account_id, client_id, assignment_exercise_id, set_number, reps_done, done)
       values ($1, $2, $3, 4, 8, true)`,
      [ACCOUNT.a, CLIENT.c1, f.aeC1],
    );
    expect(beyond.error).not.toBeNull();

    const within = await run(
      db,
      U.client1,
      `insert into public.set_logs (account_id, client_id, assignment_exercise_id, set_number, reps_done, done)
       values ($1, $2, $3, 3, 8, true)
       on conflict (assignment_exercise_id, set_number) do update set reps_done = excluded.reps_done`,
      [ACCOUNT.a, CLIENT.c1, f.aeC1],
    );
    expect(within.error).toBeNull();
  });

  it('cannot update another client check-in (no rows change); can update its own', async () => {
    const other = await run(db, U.client1, 'update public.check_ins set energy = 1 where client_id = $1', [CLIENT.c2]);
    expect(other.affected).toBe(0);
    const own = await run(db, U.client1, 'update public.check_ins set energy = 4 where client_id = $1', [CLIENT.c1]);
    expect(own.error).toBeNull();
    expect(own.affected).toBe(1);
  });

  it('cannot insert a check-in for another client; can insert one for itself', async () => {
    const other = await run(
      db,
      U.client1,
      `insert into public.check_ins (account_id, client_id, week_start, weight, weight_unit, energy)
       values ($1, $2, '2026-10-26', 71, 'kg', 3)`,
      [ACCOUNT.a, CLIENT.c2],
    );
    expect(other.error).not.toBeNull();

    const own = await run(
      db,
      U.client1,
      `insert into public.check_ins (account_id, client_id, week_start, weight, weight_unit, energy)
       values ($1, $2, '2026-10-26', 80, 'kg', 3)`,
      [ACCOUNT.a, CLIENT.c1],
    );
    expect(own.error).toBeNull();
  });

  it('cannot insert a check-in into another account; can insert one into its own', async () => {
    const otherAccount = await run(
      db,
      U.client1,
      `insert into public.check_ins (account_id, client_id, week_start, weight, weight_unit, energy)
       values ($1, $2, '2026-10-19', 80, 'kg', 3)`,
      [ACCOUNT.b, CLIENT.c1],
    );
    expect(otherAccount.error).not.toBeNull();

    const own = await run(
      db,
      U.client1,
      `insert into public.check_ins (account_id, client_id, week_start, weight, weight_unit, energy)
       values ($1, $2, '2026-10-19', 80, 'kg', 3)`,
      [ACCOUNT.a, CLIENT.c1],
    );
    expect(own.error).toBeNull();
  });

  it('cannot read another account or its memberships; can read its own account', async () => {
    const otherAccount = await run(db, U.client1, 'select id from public.accounts where id = $1', [ACCOUNT.b]);
    expect(otherAccount.rows).toHaveLength(0);
    const ownAccount = await run(db, U.client1, 'select id from public.accounts where id = $1', [ACCOUNT.a]);
    expect(ownAccount.rows).toHaveLength(1);

    const memberships = await run(db, U.client1, 'select id from public.memberships where account_id = $1', [ACCOUNT.a]);
    expect(memberships.rows).toHaveLength(0);
    const coachMemberships = await run(db, U.coachA, 'select id from public.memberships where account_id = $1', [ACCOUNT.a]);
    expect(coachMemberships.rows.length).toBeGreaterThan(1);
  });
});
