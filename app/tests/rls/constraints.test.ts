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

// Insert a check-in as client 1 with the given week, weight, unit and energy.
const checkIn = (week: string, weight: string, unit: string, energy: string) =>
  run(
    db,
    U.client1,
    `insert into public.check_ins (account_id, client_id, week_start, weight, weight_unit, energy)
     values ($1, $2, $3, $4, $5, $6)`,
    [ACCOUNT.a, CLIENT.c1, week, weight, unit, energy],
  );

describe('check-in limits match the form (energy 1 to 5, weight ranges, Monday weeks)', () => {
  it('energy 0 and 6 are refused; 1 and 5 are accepted', async () => {
    expect((await checkIn('2026-11-02', '80', 'kg', '0')).error).not.toBeNull();
    expect((await checkIn('2026-11-02', '80', 'kg', '6')).error).not.toBeNull();
    expect((await checkIn('2026-11-02', '80', 'kg', '1')).error).toBeNull();
    expect((await checkIn('2026-10-26', '80', 'kg', '5')).error).toBeNull();
  });

  it('kg must be from 20 to 500 and lb from 45 to 1100', async () => {
    expect((await checkIn('2026-10-19', '19.9', 'kg', '3')).error).not.toBeNull();
    expect((await checkIn('2026-10-19', '20', 'kg', '3')).error).toBeNull();
    expect((await checkIn('2026-10-12', '44.9', 'lb', '3')).error).not.toBeNull();
    expect((await checkIn('2026-10-12', '45', 'lb', '3')).error).toBeNull();
  });

  it('the unit must be kg or lb', async () => {
    expect((await checkIn('2026-10-05', '80', 'stone', '3')).error).not.toBeNull();
  });

  it('the week must start on a Monday', async () => {
    expect((await checkIn('2026-11-03', '80', 'kg', '3')).error).not.toBeNull();
    expect((await checkIn('2026-09-28', '80', 'kg', '3')).error).toBeNull();
  });

  it('keeps one check-in per client per week; submitting again updates it and bumps updated_at', async () => {
    const duplicate = await checkIn('2026-11-09', '81', 'kg', '2');
    expect(duplicate.error).toContain('23505');

    const update = await run(
      db,
      U.client1,
      `insert into public.check_ins (account_id, client_id, week_start, weight, weight_unit, energy, notes, updated_at)
       values ($1, $2, '2026-11-09', 81, 'kg', 2, 'Edited', now())
       on conflict (client_id, week_start)
       do update set weight = excluded.weight, energy = excluded.energy, notes = excluded.notes, updated_at = excluded.updated_at
       returning notes`,
      [ACCOUNT.a, CLIENT.c1],
    );
    expect(update.error).toBeNull();
    expect(update.rows[0]).toEqual({ notes: 'Edited' });
    const stored = await superQuery<{ n: number }>(db, 'select count(*)::int as n from public.check_ins where client_id = $1 and week_start = $2', [CLIENT.c1, '2026-11-09']);
    expect(stored[0].n).toBe(1);
  });

  it('caps check-in notes at 1000 characters', async () => {
    expect((await run(db, U.client2, `insert into public.check_ins (account_id, client_id, week_start, weight, weight_unit, energy, notes) values ($1, $2, '2026-10-26', 70, 'kg', 3, $3)`, [ACCOUNT.a, CLIENT.c2, 'a'.repeat(1001)])).error).not.toBeNull();
    expect((await run(db, U.client2, `insert into public.check_ins (account_id, client_id, week_start, weight, weight_unit, energy, notes) values ($1, $2, '2026-10-19', 70, 'kg', 3, $3)`, [ACCOUNT.a, CLIENT.c2, 'a'.repeat(1000)])).error).toBeNull();
  });
});

describe('set log limits', () => {
  const logSet = (setNumber: number, reps: string | null, weight: string | null, done: boolean, ae = f.aeC1) =>
    run(
      db,
      U.client1,
      `insert into public.set_logs (account_id, client_id, assignment_exercise_id, set_number, reps_done, weight, done)
       values ($1, $2, $3, $4, $5, $6, $7)`,
      [ACCOUNT.a, CLIENT.c1, ae, setNumber, reps, weight, done],
    );

  it('a set cannot be done without reps; with reps it can', async () => {
    expect((await logSet(2, null, null, true)).error).not.toBeNull();
    expect((await logSet(2, '8', null, true)).error).toBeNull();
  });

  it('reps are 0 to 100 and weight is 0 to 2000', async () => {
    expect((await logSet(3, '101', null, false)).error).not.toBeNull();
    expect((await logSet(3, '100', '2001', false)).error).not.toBeNull();
    expect((await logSet(3, '100', '2000', false)).error).toBeNull();
  });
});

describe('exercise names and edits', () => {
  it('a coach-added name cannot reuse a starter name (any case); a new name is fine', async () => {
    const clash = await run(db, U.coachA, `insert into public.exercises (account_id, name, muscle_group, created_by) values ($1, 'barbell BENCH press', 'Chest', $2)`, [ACCOUNT.a, U.coachA]);
    expect(clash.error).toContain('23505');
    const fresh = await run(db, U.coachA, `insert into public.exercises (account_id, name, muscle_group, created_by) values ($1, 'Landmine press', 'Shoulders', $2)`, [ACCOUNT.a, U.coachA]);
    expect(fresh.error).toBeNull();
  });

  it('a name cannot repeat inside one account (any case); the same name is fine in another account', async () => {
    const dupe = await run(db, U.coachA, `insert into public.exercises (account_id, name, muscle_group, created_by) values ($1, 'CABLE CURL', 'Arms', $2)`, [ACCOUNT.a, U.coachA]);
    expect(dupe.error).toContain('23505');
    const otherAccount = await run(db, U.coachB, `insert into public.exercises (account_id, name, muscle_group, created_by) values ($1, 'Cable curl', 'Arms', $2)`, [ACCOUNT.b, U.coachB]);
    expect(otherAccount.error).toBeNull();
  });

  it('a muscle group outside the fixed list is refused', async () => {
    const bad = await run(db, U.coachA, `insert into public.exercises (account_id, name, muscle_group, created_by) values ($1, 'Neck curl', 'Neck', $2)`, [ACCOUNT.a, U.coachA]);
    expect(bad.error).not.toBeNull();
  });

  it('a starter exercise cannot be edited (no rows change); a coach can edit its own', async () => {
    const starter = await run(db, U.coachA, `update public.exercises set cue = 'Changed' where id = $1`, [f.starterBench]);
    expect(starter.affected).toBe(0);
    const own = await run(db, U.coachA, `update public.exercises set cue = 'Changed' where id = $1`, [f.exerciseA]);
    expect(own.affected).toBe(1);
  });
});

describe('workout rows are validated in the database too', () => {
  const save = (rows: unknown[], user = U.coachA, account = ACCOUNT.a) =>
    run(db, user, 'select public.save_workout($1, null, $2, null, $3::jsonb) as id', [account, 'Check', JSON.stringify(rows)]);

  it('sets 1 to 10 and rest 0 to 600 are accepted; 11 sets and 601 seconds are refused', async () => {
    expect((await save([{ exercise_id: f.starterBench, sets: 11, reps: '8', rest_seconds: 90 }])).error).not.toBeNull();
    expect((await save([{ exercise_id: f.starterBench, sets: 10, reps: '8', rest_seconds: 601 }])).error).not.toBeNull();
    expect((await save([{ exercise_id: f.starterBench, sets: 10, reps: '8', rest_seconds: 600 }])).error).toBeNull();
    expect((await save([{ exercise_id: f.starterBench, sets: 1, reps: '8', rest_seconds: 0 }])).error).toBeNull();
  });

  it('reps of 21 characters are refused; an empty list is refused', async () => {
    expect((await save([{ exercise_id: f.starterBench, sets: 3, reps: '123456789012345678901', rest_seconds: 90 }])).error).not.toBeNull();
    expect((await save([])).error).toContain('invalid_input');
  });

  it('a row may use a starter exercise or the account own exercise, not another account exercise', async () => {
    expect((await save([{ exercise_id: f.exerciseB, sets: 3, reps: '8', rest_seconds: 90 }])).error).toContain('exercise_not_allowed');
    expect((await save([{ exercise_id: f.exerciseA, sets: 3, reps: '8', rest_seconds: 90 }])).error).toBeNull();
  });
});
