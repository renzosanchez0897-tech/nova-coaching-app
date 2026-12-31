import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabaseWithLatest, run, superQuery } from './harness';
import { ACCOUNT, CLIENT, U, seed, type Fixture } from './fixtures';

// Workout templates: the coach of the account saves a program in one call, and assigns it to a client, which copies it.
// Nobody else can save, assign or read them, and the client's workouts are copies that later edits do not change.

let db: PGlite;
let fixture: Fixture;
let starter = '';
let starterTwo = '';
let templateId = '';
let otherAccountExercise = '';

beforeAll(async () => {
  db = await createDatabaseWithLatest();
  fixture = await seed(db);
  const [one, two] = await superQuery<{ id: string }>(
    db,
    `insert into public.exercises (account_id, name, muscle_group, type) values
       (null, 'Template test squat', 'Legs', 'strength'), (null, 'Template test bike', 'Cardio', 'cardio') returning id`,
  );
  starter = one.id;
  starterTwo = two.id;
  const [other] = await superQuery<{ id: string }>(
    db,
    `insert into public.exercises (account_id, name, muscle_group) values ($1, 'Private move', 'Core') returning id`,
    [ACCOUNT.b],
  );
  otherAccountExercise = other.id;
});

afterAll(async () => {
  await db?.close();
});

const dayOne = (exerciseIds: string[]) => ({
  name: 'Upper A',
  kind: 'workout',
  notes: 'Warm up first.',
  groups: [{ key: 'g1', label: 'Superset', rounds: 3, position: 0 }],
  exercises: exerciseIds.map((id, index) => ({
    exercise_id: id,
    track: 'strength',
    warmup_sets: 0,
    working_sets: 4,
    reps: '6-8',
    distance_or_time: null,
    intensity: 'RPE 8',
    tempo: '20X1',
    rest: index === 0 ? '90s' : '2 min',
    ask_rpe: index === 0,
    instructions: 'Keep the bar close.',
    alternative_exercise_id: null,
    group_key: 'g1',
  })),
});

const restDay = { name: 'Rest', kind: 'rest', notes: null, groups: [], exercises: [] };

describe('saving a template', () => {
  it('the coach saves days, groups and exercises in one call', async () => {
    const result = await run<{ id: string }>(
      db,
      U.coachA,
      'select public.save_workout_template($1, null, $2, $3, $4::jsonb) as id',
      [ACCOUNT.a, 'Hypertrophy Phase 1', 'Warm up.', JSON.stringify([dayOne([starter, starterTwo]), restDay])],
    );
    expect(result.error).toBeNull();
    templateId = result.rows[0].id;

    const days = await run<{ name: string; kind: string }>(
      db,
      U.coachA,
      'select name, kind from public.template_days where template_id = $1 order by position',
      [templateId],
    );
    expect(days.rows).toEqual([
      { name: 'Upper A', kind: 'workout' },
      { name: 'Rest', kind: 'rest' },
    ]);

    const grouped = await run<{ group_id: string | null; rounds: number }>(
      db,
      U.coachA,
      `select te.group_id, g.rounds from public.template_exercises te join public.exercise_groups g on g.id = te.group_id order by te.position`,
    );
    expect(grouped.rows).toHaveLength(2);
    expect(grouped.rows[0].rounds).toBe(3);
  });

  it('saving again replaces the days, and the name is kept on the template', async () => {
    const result = await run<{ id: string }>(
      db,
      U.coachA,
      'select public.save_workout_template($1, $2, $3, $4, $5::jsonb) as id',
      [ACCOUNT.a, templateId, 'Hypertrophy Phase 2', null, JSON.stringify([dayOne([starter])])],
    );
    expect(result.error).toBeNull();
    const count = await superQuery<{ days: string; exercises: string }>(
      db,
      `select (select count(*) from public.template_days where template_id = $1)::text as days,
              (select count(*) from public.template_exercises te join public.template_days d on d.id = te.day_id where d.template_id = $1)::text as exercises`,
      [templateId],
    );
    expect(count[0]).toEqual({ days: '1', exercises: '1' });
  });

  it('refuses another account’s exercise, a workout day with no exercises, and a save by another coach or the client', async () => {
    const foreign = await run(
      db,
      U.coachA,
      'select public.save_workout_template($1, null, $2, null, $3::jsonb)',
      [ACCOUNT.a, 'Mine', JSON.stringify([dayOne([otherAccountExercise])])],
    );
    expect(foreign.error).not.toBeNull();

    const empty = await run(
      db,
      U.coachA,
      'select public.save_workout_template($1, null, $2, null, $3::jsonb)',
      [ACCOUNT.a, 'Empty', JSON.stringify([{ name: 'Day', kind: 'workout', groups: [], exercises: [] }])],
    );
    expect(empty.error).not.toBeNull();

    const otherCoach = await run(
      db,
      U.coachB,
      'select public.save_workout_template($1, null, $2, null, $3::jsonb)',
      [ACCOUNT.a, 'Theirs', JSON.stringify([dayOne([starter])])],
    );
    expect(otherCoach.error).not.toBeNull();

    const client = await run(
      db,
      U.client1,
      'select public.save_workout_template($1, null, $2, null, $3::jsonb)',
      [ACCOUNT.a, 'Mine too', JSON.stringify([dayOne([starter])])],
    );
    expect(client.error).not.toBeNull();
  });

  it('the coach of another account cannot see the template', async () => {
    const result = await run(db, U.coachB, 'select id from public.workout_templates');
    expect(result.rows).toHaveLength(0);
    const athlete = await run(db, U.client1, 'select id from public.workout_templates');
    expect(athlete.rows).toHaveLength(0);
  });
});

describe('assigning a template', () => {
  it('copies each workout day onto its weekday for the weeks asked, with the client’s settings', async () => {
    // A two-day program: Day 1 is a workout, Day 2 is a rest day that is not scheduled.
    const saved = await run<{ id: string }>(
      db,
      U.coachA,
      'select public.save_workout_template($1, null, $2, null, $3::jsonb) as id',
      [ACCOUNT.a, 'Copy test', JSON.stringify([dayOne([starter]), restDay])],
    );
    const copyTemplate = saved.rows[0].id;

    const assigned = await run<{ n: number }>(
      db,
      U.coachA,
      'select public.assign_workout_template($1, $2, $3::date, $4, $5::jsonb) as n',
      [CLIENT.c1, copyTemplate, '2026-12-03', 2, JSON.stringify({ '0': 4 })],
    );
    expect(assigned.error).toBeNull();
    expect(assigned.rows[0].n).toBe(2);

    const dates = await run<{ assigned_on: string; program_name: string; workout_name: string }>(
      db,
      U.client1,
      `select to_char(assigned_on, 'YYYY-MM-DD') as assigned_on, program_name, workout_name
       from public.assignments where program_name = 'Copy test' order by assigned_on`,
    );
    expect(dates.rows).toEqual([
      { assigned_on: '2026-12-04', program_name: 'Copy test', workout_name: 'Upper A' },
      { assigned_on: '2026-12-11', program_name: 'Copy test', workout_name: 'Upper A' },
    ]);

    const exercise = await run<{ rest_seconds: number; track: string; group_label: string; group_rounds: number; ask_rpe: boolean; instructions: string; tempo: string }>(
      db,
      U.client1,
      `select ae.rest_seconds, ae.track, ae.group_label, ae.group_rounds, ae.ask_rpe, ae.instructions, ae.tempo
       from public.assignment_exercises ae join public.assignments a on a.id = ae.assignment_id
       where a.program_name = 'Copy test' order by a.assigned_on`,
    );
    expect(exercise.rows[0]).toEqual({
      rest_seconds: 90,
      track: 'strength',
      group_label: 'Superset',
      group_rounds: 3,
      ask_rpe: true,
      instructions: 'Keep the bar close.',
      tempo: '20X1',
    });
    templateId = copyTemplate;
  });

  it('a later edit to the template does not change what was already given', async () => {
    const before = await run<{ n: number }>(db, U.client1, `select count(*)::int as n from public.assignments where program_name = 'Copy test'`);
    await run(
      db,
      U.coachA,
      `update public.template_exercises set reps = '1-2', working_sets = 9 where day_id in (select id from public.template_days where template_id = $1)`,
      [templateId],
    );
    await run(db, U.coachA, `update public.template_days set name = 'Renamed' where template_id = $1`, [templateId]);
    const after = await run<{ reps: string; sets: number; workout_name: string }>(
      db,
      U.client1,
      `select ae.reps, ae.sets, a.workout_name from public.assignment_exercises ae join public.assignments a on a.id = ae.assignment_id
       where a.program_name = 'Copy test'`,
    );
    expect(before.rows[0].n).toBe(2);
    expect(after.rows.every((row) => row.reps === '6-8' && row.sets === 4 && row.workout_name === 'Upper A')).toBe(true);
  });

  it('another coach cannot assign it, and the client cannot either', async () => {
    const other = await run(
      db,
      U.coachB,
      'select public.assign_workout_template($1, $2, $3::date, 1, $4::jsonb)',
      [CLIENT.c1, templateId, '2026-12-03', JSON.stringify({ '0': 0 })],
    );
    expect(other.error).not.toBeNull();
    const client = await run(
      db,
      U.client1,
      'select public.assign_workout_template($1, $2, $3::date, 1, $4::jsonb)',
      [CLIENT.c1, templateId, '2026-12-03', JSON.stringify({ '0': 0 })],
    );
    expect(client.error).not.toBeNull();
  });

  it('refuses a weeks count outside 1 to 12', async () => {
    const result = await run(
      db,
      U.coachA,
      'select public.assign_workout_template($1, $2, $3::date, 13, $4::jsonb)',
      [CLIENT.c1, templateId, '2026-12-03', JSON.stringify({ '0': 0 })],
    );
    expect(result.error).not.toBeNull();
  });
});

describe('the library', () => {
  it('a new exercise type is one of the four, and a video link must be secure', async () => {
    const badType = await run(db, U.coachA, `insert into public.exercises (account_id, name, muscle_group, type, created_by) values ($1, 'X', 'Core', 'yoga', $2)`, [ACCOUNT.a, U.coachA]);
    expect(badType.error).not.toBeNull();
    const plainLink = await run(
      db,
      U.coachA,
      `insert into public.exercises (account_id, name, muscle_group, video_url, created_by) values ($1, 'Y', 'Core', 'http://example.com/v', $2)`,
      [ACCOUNT.a, U.coachA],
    );
    expect(plainLink.error).not.toBeNull();
  });

  it('the fixtures still load their own exercises for the account', async () => {
    expect(fixture.exerciseA).toBeTruthy();
    expect(CLIENT.c1).toBeTruthy();
  });
});
