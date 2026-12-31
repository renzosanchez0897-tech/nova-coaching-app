import { describe, expect, it } from 'vitest';
import { dayStreakText, DAY_MILESTONES, isMilestone, runs, weekStreakText, WEEK_MILESTONES, type PeriodState } from '@/lib/streaks';

// A day run: the days in `achieved` count, the current day is neutral until it is achieved, and any other day breaks.
function dayState(achieved: Set<string>, current: string) {
  return (day: string): PeriodState => {
    if (achieved.has(day)) return 'counted';
    return day === current ? 'neutral' : 'broken';
  };
}

describe('runs over days', () => {
  const current = '2026-12-03';
  const oldest = '2026-11-25';

  it('counts back from yesterday while today is not reached yet', () => {
    const achieved = new Set(['2026-11-30', '2026-12-01', '2026-12-02']);
    expect(runs(oldest, current, 1, dayState(achieved, current))).toEqual({ current: 3, best: 3 });
  });

  it('counts today once it is reached', () => {
    const achieved = new Set(['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03']);
    expect(runs(oldest, current, 1, dayState(achieved, current))).toEqual({ current: 4, best: 4 });
  });

  it('a gap ends the run, and the best run is kept', () => {
    // 11-28 is missed, so the first run ends there. 12-01 and 12-02 are missed too, so the current run is 0.
    const achieved = new Set(['2026-11-26', '2026-11-27', '2026-11-29', '2026-11-30']);
    expect(runs(oldest, current, 1, dayState(achieved, current))).toEqual({ current: 0, best: 2 });
  });

  it('a gap in the middle does not stop a later run from counting', () => {
    const achieved = new Set(['2026-11-26', '2026-11-27', '2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02']);
    expect(runs(oldest, current, 1, dayState(achieved, current))).toEqual({ current: 4, best: 4 });
  });

  it('gives zero when nothing counts', () => {
    expect(runs(oldest, current, 1, dayState(new Set(), current))).toEqual({ current: 0, best: 0 });
  });
});

describe('runs over weeks', () => {
  it('skips a neutral week without breaking the run, and a broken week ends it', () => {
    const states: Record<string, PeriodState> = {
      '2026-11-02': 'counted',
      '2026-11-09': 'neutral',
      '2026-11-16': 'counted',
      '2026-11-23': 'broken',
      '2026-11-30': 'neutral',
    };
    expect(runs('2026-11-02', '2026-11-30', 7, (week) => states[week])).toEqual({ current: 0, best: 2 });
  });

  it('keeps the run going through a neutral week', () => {
    const states: Record<string, PeriodState> = {
      '2026-11-02': 'counted',
      '2026-11-09': 'neutral',
      '2026-11-16': 'counted',
      '2026-11-23': 'counted',
      '2026-11-30': 'neutral',
    };
    expect(runs('2026-11-02', '2026-11-30', 7, (week) => states[week])).toEqual({ current: 3, best: 3 });
  });
});

describe('milestones and words', () => {
  it('celebrates the day and week counts from the brief', () => {
    expect(DAY_MILESTONES).toEqual([7, 14, 30, 60, 100]);
    expect(WEEK_MILESTONES).toEqual([4, 8, 12, 26, 52]);
    expect(isMilestone(7, DAY_MILESTONES)).toBe(true);
    expect(isMilestone(8, DAY_MILESTONES)).toBe(false);
    expect(isMilestone(4, WEEK_MILESTONES)).toBe(true);
  });

  it('reads the counts in words', () => {
    expect(dayStreakText(12)).toBe('12 days in a row');
    expect(weekStreakText(1)).toBe('1 week in a row');
    expect(weekStreakText(3)).toBe('3 weeks in a row');
  });
});
