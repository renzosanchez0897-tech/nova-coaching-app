import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabaseWithLatest, run, superQuery } from './harness';
import { ACCOUNT, U, seed, type Fixture } from './fixtures';

// Deleting a single workout: only the coach of the account can, and its exercise rows go with it. Workouts already
// given to clients are copies in assignments, so they are kept.

let db: PGlite;
let fixture: Fixture;

beforeAll(async () => {
  db = await createDatabaseWithLatest();
  fixture = await seed(db);
});

afterAll(async () => {
  await db?.close();
});

describe('deleting a single workout', () => {
  it('another coach and the client cannot delete it', async () => {
    const other = await run(db, U.coachB, 'select public.delete_workout($1, $2)', [ACCOUNT.a, fixture.workoutA]);
    expect(other.error).not.toBeNull();
    const client = await run(db, U.client1, 'select public.delete_workout($1, $2)', [ACCOUNT.a, fixture.workoutA]);
    expect(client.error).not.toBeNull();
    const still = await superQuery<{ n: string }>(db, 'select count(*)::text as n from public.workouts where id = $1', [fixture.workoutA]);
    expect(still[0].n).toBe('1');
  });

  it('the coach of the account deletes it, and its exercise rows go too', async () => {
    const before = await superQuery<{ n: string }>(
      db,
      'select count(*)::text as n from public.workout_exercises where workout_id = $1',
      [fixture.workoutA],
    );
    expect(Number(before[0].n)).toBeGreaterThan(0);

    const result = await run(db, U.coachA, 'select public.delete_workout($1, $2)', [ACCOUNT.a, fixture.workoutA]);
    expect(result.error).toBeNull();

    const left = await superQuery<{ workouts: string; rows: string }>(
      db,
      `select (select count(*) from public.workouts where id = $1)::text as workouts,
              (select count(*) from public.workout_exercises where workout_id = $1)::text as rows`,
      [fixture.workoutA],
    );
    expect(left[0]).toEqual({ workouts: '0', rows: '0' });
  });

  it('a workout that is already gone cannot be deleted again', async () => {
    const again = await run(db, U.coachA, 'select public.delete_workout($1, $2)', [ACCOUNT.a, fixture.workoutA]);
    expect(again.error).not.toBeNull();
  });

  it('the other workout is untouched', async () => {
    const rest = await superQuery<{ n: string }>(db, 'select count(*)::text as n from public.workouts where id = $1', [fixture.workoutB]);
    expect(rest[0].n).toBe('1');
  });
});
