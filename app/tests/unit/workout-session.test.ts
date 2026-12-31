import { describe, expect, it } from 'vitest';
import {
  addRest,
  defaultWorkoutId,
  elapsedSeconds,
  exerciseHistory,
  formatClock,
  lastWeightFor,
  newRecords,
  restLeft,
  sessionVolume,
  tickValues,
  toggleClock,
  toggleRest,
  wholeTarget,
  workoutStatus,
} from '@/lib/workout-session';

describe('workout status and clock labels', () => {
  it('names the status from the sets done', () => {
    expect(workoutStatus({ total: 12, done: 0 })).toBe('Not started');
    expect(workoutStatus({ total: 12, done: 3 })).toBe('In progress');
    expect(workoutStatus({ total: 12, done: 12 })).toBe('Done');
    expect(workoutStatus({ total: 0, done: 0 })).toBe('Not started');
  });

  it('formats seconds as a clock', () => {
    expect(formatClock(2)).toBe('0:02');
    expect(formatClock(760)).toBe('12:40');
    expect(formatClock(3723)).toBe('1:02:03');
    expect(formatClock(-5)).toBe('0:00');
  });
});

describe('ticking a set (fix 6)', () => {
  it('keeps typed values', () => {
    expect(tickValues({ reps: '10', weight: '60' }, { targetReps: '8', lastWeight: 55 })).toEqual({ ok: true, reps: '10', weight: '60' });
  });

  it('fills an empty set from a plain target and last session', () => {
    expect(tickValues({ reps: '', weight: '' }, { targetReps: '8', lastWeight: 55 })).toEqual({ ok: true, reps: '8', weight: '55' });
    expect(tickValues({ reps: '', weight: '' }, { targetReps: '8', lastWeight: null })).toEqual({ ok: true, reps: '8', weight: '' });
  });

  it('asks for reps when the target is a range or a word', () => {
    expect(tickValues({ reps: '', weight: '40' }, { targetReps: '6-8', lastWeight: null })).toEqual({ ok: false, ask: 'reps' });
    expect(tickValues({ reps: ' ', weight: '' }, { targetReps: 'AMRAP', lastWeight: 20 })).toEqual({ ok: false, ask: 'reps' });
    expect(wholeTarget('12')).toBe(12);
    expect(wholeTarget('150')).toBeNull();
  });
});

describe('workout clock and rest timer', () => {
  it('leaves paused time out of the elapsed time', () => {
    const start = { startedAt: 0, pausedAt: null, pausedMs: 0 };
    const paused = toggleClock(start, 60_000);
    expect(elapsedSeconds(paused, 120_000)).toBe(60);
    const resumed = toggleClock(paused, 90_000);
    expect(elapsedSeconds(resumed, 120_000)).toBe(90);
  });

  it('counts the rest down, pauses it and adds 15 seconds', () => {
    const rest = { endsAt: 90_000, total: 90, pausedLeft: null };
    expect(restLeft(rest, 0)).toBe(90);
    expect(restLeft(rest, 89_500)).toBe(1);
    expect(restLeft(rest, 95_000)).toBe(0);
    const paused = toggleRest(rest, 30_000);
    expect(restLeft(paused, 80_000)).toBe(60);
    expect(restLeft(addRest(paused, 15), 80_000)).toBe(75);
    const resumed = toggleRest(addRest(paused, 15), 80_000);
    expect(restLeft(resumed, 80_000)).toBe(75);
    expect(restLeft(addRest(rest, 15), 0)).toBe(105);
  });
});

describe('volume, history and records', () => {
  it('adds reps times weight for done sets only', () => {
    expect(
      sessionVolume([
        { reps: '10', weight: '50', done: true },
        { reps: '8', weight: '', done: true },
        { reps: '8', weight: '60', done: false },
      ]),
    ).toBe(500);
  });

  it('reads last session weights and the best weight per exercise', () => {
    const history = exerciseHistory([
      { exercise_name: 'Bench Press', assigned_on: '2026-12-01', sets: [{ set_number: 1, reps_done: 8, weight: 70, done: true }] },
      {
        exercise_name: 'bench press',
        assigned_on: '2026-12-08',
        sets: [
          { set_number: 1, reps_done: 8, weight: 60, done: true },
          { set_number: 2, reps_done: 8, weight: 62.5, done: true },
        ],
      },
    ]);
    const bench = history.get('bench press');
    expect(bench?.best).toBe(70);
    expect(lastWeightFor(bench, 1)).toBe(60);
    expect(lastWeightFor(bench, 4)).toBe(62.5);
    expect(lastWeightFor(undefined, 1)).toBeNull();
  });

  it('finds records only above an earlier best', () => {
    const history = new Map([
      ['bench press', { best: 70 }],
      ['row', { best: null }],
    ]);
    expect(
      newRecords(
        [
          { name: 'Bench Press', sets: [{ reps: '5', weight: '72.5', done: true }] },
          { name: 'Row', sets: [{ reps: '10', weight: '40', done: true }] },
          { name: 'Squat', sets: [{ reps: '5', weight: '100', done: true }] },
        ],
        history,
      ),
    ).toEqual([{ name: 'Bench Press', weight: 72.5 }]);
  });
});

describe('which workout the plan opens on', () => {
  const workouts = [
    { id: 'a', assigned_on: '2026-12-08', finished: true },
    { id: 'b', assigned_on: '2026-12-10', finished: true },
    { id: 'c', assigned_on: '2026-12-10', finished: false },
    { id: 'd', assigned_on: '2026-12-12', finished: false },
  ];
  it('opens the one asked for, else today unfinished, else the next, else the latest', () => {
    expect(defaultWorkoutId(workouts, '2026-12-10', 'a')).toBe('a');
    expect(defaultWorkoutId(workouts, '2026-12-10', 'zzz')).toBe('c');
    expect(defaultWorkoutId(workouts, '2026-12-11', undefined)).toBe('d');
    expect(defaultWorkoutId(workouts.slice(0, 2), '2026-12-11', undefined)).toBe('b');
    expect(defaultWorkoutId([], '2026-12-11', undefined)).toBeNull();
  });
});
