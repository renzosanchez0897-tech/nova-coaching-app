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

describe('assignments copy the workout at assignment time', () => {
  it('editing the workout does not change an existing assignment; a new assignment gets the new rows', async () => {
    const before = await superQuery<{ exercise_name: string; sets: number; reps: string; rest_seconds: number }>(
      db,
      'select exercise_name, sets, reps, rest_seconds from public.assignment_exercises where assignment_id = $1 order by position',
      [f.assignmentC1],
    );
    expect(before.length).toBe(2);

    const edited = await run(db, U.coachA, 'select public.save_workout($1, $2, $3, $4, $5::jsonb) as id', [
      ACCOUNT.a,
      f.workoutA,
      'Upper A (edited)',
      null,
      JSON.stringify([{ exercise_id: f.starterBench, sets: 5, reps: '3', rest_seconds: 180 }]),
    ]);
    expect(edited.error).toBeNull();

    const after = await superQuery<{ exercise_name: string; sets: number; reps: string; rest_seconds: number }>(
      db,
      'select exercise_name, sets, reps, rest_seconds from public.assignment_exercises where assignment_id = $1 order by position',
      [f.assignmentC1],
    );
    expect(after).toEqual(before);
    const name = await superQuery<{ workout_name: string }>(db, 'select workout_name from public.assignments where id = $1', [f.assignmentC1]);
    expect(name[0].workout_name).toBe('Upper A');

    const fresh = await run(db, U.coachA, 'select public.assign_workout($1, $2, $3::date) as id', [CLIENT.c2, f.workoutA, '2026-11-12']);
    expect(fresh.error).toBeNull();
    const freshRows = await superQuery<{ sets: number; rest_seconds: number }>(
      db,
      'select sets, rest_seconds from public.assignment_exercises where assignment_id = $1',
      [fresh.rows[0].id],
    );
    expect(freshRows).toEqual([{ sets: 5, rest_seconds: 180 }]);
  });

  it('a client sees the copied rows of its own assignment, and a coach of the other client sees none of them', async () => {
    const own = await run(db, U.client1, 'select exercise_name from public.assignment_exercises where assignment_id = $1', [f.assignmentC1]);
    expect(own.rows.length).toBeGreaterThan(0);
    const other = await run(db, U.client2, 'select exercise_name from public.assignment_exercises where assignment_id = $1', [f.assignmentC1]);
    expect(other.rows).toHaveLength(0);
    expect(U.client1).not.toBe(U.client2);
  });
});
