import { describe, expect, it } from 'vitest';
import { trainingWeeks, weekLabel, weekWorkout, workoutNote, type AssignedRow, type WeekWorkout } from '@/lib/training-weeks';

const workout = (date: string, name = 'Upper', done = 0, total = 10): WeekWorkout => ({ id: `${date}-${name}`, name, date, done, total });
const TODAY = '2026-12-18'; // a Friday

describe('trainingWeeks', () => {
  it('splits workouts into this week, the weeks ahead soonest first and earlier weeks latest first', () => {
    const weeks = trainingWeeks(
      ['2027-01-04', '2026-12-21', '2026-12-20', '2026-12-14', '2026-12-13', '2026-12-01'].map((date) => workout(date)),
      TODAY,
    );
    expect(weeks.current.start).toBe('2026-12-14');
    expect(weeks.current.workouts.map((w) => w.date)).toEqual(['2026-12-14', '2026-12-20']); // Monday first, Sunday last
    expect(weeks.upcoming.map((week) => week.start)).toEqual(['2026-12-21', '2027-01-04']);
    expect(weeks.earlier.map((week) => week.start)).toEqual(['2026-12-07', '2026-11-30']);
  });

  it('keeps this week when nothing is assigned in it', () => {
    const weeks = trainingWeeks([workout('2027-01-04')], TODAY);
    expect(weeks.current).toEqual({ start: '2026-12-14', workouts: [], finished: 0 });
  });

  it('keeps two workouts on one day and counts the finished ones', () => {
    const { current } = trainingWeeks([workout('2026-12-15', 'Upper', 10), workout('2026-12-15', 'Abs', 3), workout('2026-12-16', 'Off', 0, 0)], TODAY);
    expect(current.workouts.map((w) => w.name)).toEqual(['Abs', 'Upper', 'Off']);
    expect(current.finished).toBe(1);
  });
});

describe('weekWorkout', () => {
  it('counts the sets marked done out of the sets assigned', () => {
    const row: AssignedRow = {
      id: 'a',
      workout_name: 'Leg 1',
      assigned_on: '2026-12-14',
      assignment_exercises: [
        { sets: 2, set_logs: [{ set_number: 1, done: true }, { set_number: 2, done: false }] },
        { sets: 1, set_logs: [{ set_number: 1, done: true }, { set_number: 2, done: true }] }, // set 2 is no longer assigned
      ],
    };
    expect(weekWorkout(row)).toEqual({ id: 'a', name: 'Leg 1', date: '2026-12-14', done: 2, total: 3 });
  });
});

describe('workoutNote', () => {
  it('says done, partly done or not logged, and nothing for what is still to come', () => {
    expect(workoutNote(workout('2026-12-14', 'A', 10), TODAY)?.label).toBe('Done');
    expect(workoutNote(workout('2026-12-14', 'A', 4), TODAY)).toEqual({ kind: 'partial', label: '4 of 10 sets' });
    expect(workoutNote(workout('2026-12-17'), TODAY)?.kind).toBe('missed');
    expect(workoutNote(workout(TODAY), TODAY)).toBeNull();
    expect(workoutNote(workout('2026-12-19'), TODAY)).toBeNull();
  });

  it('does not call a day with no sets missed', () => {
    expect(workoutNote(workout('2026-12-14', 'Off', 0, 0), TODAY)).toBeNull();
  });
});

describe('weekLabel', () => {
  it('shortens a week in one month, and names the year only when it is not this year', () => {
    expect(weekLabel('2026-12-14', TODAY)).toBe('Dec 14 – 20');
    expect(weekLabel('2026-12-28', TODAY)).toBe('Dec 28 – Jan 3');
    expect(weekLabel('2027-01-04', TODAY)).toBe('Jan 4 – 10, 2027');
  });
});
