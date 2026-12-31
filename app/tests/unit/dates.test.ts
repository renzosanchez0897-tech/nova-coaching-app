import { describe, expect, it } from 'vitest';
import { addDays, isIsoDate, localIsoDate, weekStartOf } from '@/lib/dates';

describe('weekStartOf (weeks start on Monday)', () => {
  it('returns the Monday of the same week', () => {
    // 2026-11-10 is a Tuesday, so its week starts on Monday 2026-11-09.
    expect(weekStartOf('2026-11-10')).toBe('2026-11-09');
  });

  it('keeps a Monday as its own week start', () => {
    expect(weekStartOf('2026-11-09')).toBe('2026-11-09');
  });

  it('puts a Sunday in the week that began the Monday before', () => {
    expect(weekStartOf('2026-11-15')).toBe('2026-11-09');
  });

  it('always returns a Monday', () => {
    for (let offset = 0; offset < 14; offset += 1) {
      const start = weekStartOf(addDays('2026-11-01', offset));
      expect(new Date(`${start}T00:00:00Z`).getUTCDay()).toBe(1);
    }
  });
});

describe('date helpers', () => {
  it('accepts only real ISO dates', () => {
    expect(isIsoDate('2026-11-10')).toBe(true);
    expect(isIsoDate('2026-02-29')).toBe(false);
    expect(isIsoDate('10/11/2026')).toBe(false);
    expect(isIsoDate('')).toBe(false);
  });

  it('adds days across month boundaries', () => {
    expect(addDays('2026-10-31', 1)).toBe('2026-11-01');
    expect(addDays('2026-11-01', -1)).toBe('2026-10-31');
  });

  it('formats the local calendar date with zero padding', () => {
    expect(localIsoDate(new Date(2026, 0, 5, 23, 30))).toBe('2026-01-05');
  });
});
