import { describe, expect, it } from 'vitest';
import {
  checkInDueDate,
  daysBetween,
  dateLabel,
  estimateMinutes,
  greetingFor,
  nextCheckInOpens,
  shortDateLabel,
  weekProgress,
  workoutProgress,
} from '@/lib/today';

describe('greetingFor', () => {
  it('says morning before 12:00, afternoon until 18:00, and evening after', () => {
    expect(greetingFor(0)).toBe('Good morning');
    expect(greetingFor(11)).toBe('Good morning');
    expect(greetingFor(12)).toBe('Good afternoon');
    expect(greetingFor(17)).toBe('Good afternoon');
    expect(greetingFor(18)).toBe('Good evening');
    expect(greetingFor(23)).toBe('Good evening');
  });
});

describe('date labels', () => {
  it('gives the day, date and year', () => {
    expect(dateLabel('2026-12-03')).toBe('Thursday, 3 December 2026');
  });

  it('gives the day and date without the year', () => {
    expect(shortDateLabel('2026-12-01')).toBe('Tuesday, 1 December');
  });
});

describe('check-in dates', () => {
  it('is due on Sunday when the coach has not set a day', () => {
    expect(checkInDueDate('2026-11-30', null)).toBe('2026-12-06');
  });

  it('is due on the coach’s day in the week when one is set', () => {
    expect(checkInDueDate('2026-11-30', 'mon')).toBe('2026-11-30');
    expect(checkInDueDate('2026-11-30', 'thu')).toBe('2026-12-03');
  });

  it('falls back to Sunday for a day it does not know', () => {
    expect(checkInDueDate('2026-11-30', 'xyz')).toBe('2026-12-06');
  });

  it('opens the Monday of the next week, or of the week after when the check-in is every two weeks', () => {
    expect(nextCheckInOpens('2026-11-30', null)).toBe('2026-12-07');
    expect(nextCheckInOpens('2026-11-30', 1)).toBe('2026-12-07');
    expect(nextCheckInOpens('2026-11-30', 2)).toBe('2026-12-14');
  });

  it('counts whole days between two dates', () => {
    expect(daysBetween('2026-12-03', '2026-12-06')).toBe(3);
    expect(daysBetween('2026-12-06', '2026-12-03')).toBe(-3);
    expect(daysBetween('2026-12-03', '2026-12-03')).toBe(0);
  });

  it('shows how far through the week the day is, from one seventh to all of it', () => {
    expect(weekProgress('2026-11-30', '2026-11-30')).toBeCloseTo(1 / 7);
    expect(weekProgress('2026-11-30', '2026-12-03')).toBeCloseTo(4 / 7);
    expect(weekProgress('2026-11-30', '2026-12-06')).toBe(1);
  });
});

describe('workouts', () => {
  it('estimates a workout at about 45 seconds a set, plus the rest, and at least a minute', () => {
    expect(estimateMinutes([{ sets: 3, rest_seconds: 90 }])).toBe(7);
    expect(estimateMinutes([])).toBe(1);
  });

  it('counts the sets marked done, and gives the finish time only when all are done', () => {
    const partial = workoutProgress([
      {
        sets: 2,
        set_logs: [
          { set_number: 1, done: true, updated_at: '2026-12-03T10:00:00Z' },
          { set_number: 2, done: false, updated_at: '2026-12-03T10:01:00Z' },
        ],
      },
    ]);
    expect(partial).toEqual({ total: 2, done: 1, finishedAt: null });

    const finished = workoutProgress([
      {
        sets: 2,
        set_logs: [
          { set_number: 1, done: true, updated_at: '2026-12-03T10:00:00Z' },
          { set_number: 2, done: true, updated_at: '2026-12-03T10:05:00Z' },
        ],
      },
    ]);
    expect(finished).toEqual({ total: 2, done: 2, finishedAt: '2026-12-03T10:05:00Z' });
  });

  it('ignores a set number that the exercise does not have', () => {
    const progress = workoutProgress([{ sets: 1, set_logs: [{ set_number: 2, done: true }] }]);
    expect(progress.done).toBe(0);
  });
});
