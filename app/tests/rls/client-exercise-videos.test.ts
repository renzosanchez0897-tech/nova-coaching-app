import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabaseWithLatest, run, superQuery } from './harness';
import { ACCOUNT, CLIENT, U, seed } from './fixtures';

// A client reads the exercises in their own workouts (20261209110000_client_exercise_videos.sql), so the clip and thumbnail
// of a coach's own library exercise reach the client. An exercise the client is not assigned stays hidden.

let db: PGlite;
const CLIP = 'https://novacoachingapp.vercel.app/exercise-videos/test-stretch.mp4';
let stretchId = '';

beforeAll(async () => {
  db = await createDatabaseWithLatest();
  await seed(db);

  // A coach-made exercise that only client 2 is assigned.
  const made = await run<{ id: string }>(
    db,
    U.coachA,
    `insert into public.exercises (account_id, name, muscle_group, equipment, cue, created_by, video_url)
     values ($1, 'Private stretch', 'Core', 'Mat', 'Breathe out.', $2, $3) returning id`,
    [ACCOUNT.a, U.coachA, CLIP],
  );
  expect(made.error).toBeNull();
  stretchId = made.rows[0].id;

  const saved = await run<{ save_workout: string }>(
    db,
    U.coachA,
    `select public.save_workout($1, null, 'Stretch day', null, $2::jsonb) as save_workout`,
    [ACCOUNT.a, JSON.stringify([{ exercise_id: stretchId, sets: 1, reps: '30', rest_seconds: 30 }])],
  );
  expect(saved.error).toBeNull();
  const assigned = await run(db, U.coachA, `select public.assign_workout($1, $2, '2026-11-14'::date)`, [CLIENT.c2, saved.rows[0].save_workout]);
  expect(assigned.error).toBeNull();
});

afterAll(async () => {
  await db?.close();
});

describe('a client reads the exercises in their own workouts', () => {
  it('client 2 reads the exercise and its clip', async () => {
    const read = await run<{ video_url: string | null }>(db, U.client2, 'select video_url from public.exercises where id = $1', [stretchId]);
    expect(read.error).toBeNull();
    expect(read.rows).toHaveLength(1);
    expect(read.rows[0].video_url).toBe(CLIP);
  });

  it('client 1, who is not assigned it, does not read it', async () => {
    const read = await run(db, U.client1, 'select id from public.exercises where id = $1', [stretchId]);
    expect(read.rows).toHaveLength(0);
  });

  it('client 1 reads the coach’s exercise from their own workout', async () => {
    const cableCurl = await superQuery<{ id: string }>(db, `select id from public.exercises where name = 'Cable curl'`);
    const read = await run(db, U.client1, 'select id from public.exercises where id = $1', [cableCurl[0].id]);
    expect(read.rows).toHaveLength(1);
  });

  it('a client does not read exercises of another account', async () => {
    const sledPush = await superQuery<{ id: string }>(db, `select id from public.exercises where name = 'Sled push'`);
    const read = await run(db, U.client1, 'select id from public.exercises where id = $1', [sledPush[0].id]);
    expect(read.rows).toHaveLength(0);
  });
});
