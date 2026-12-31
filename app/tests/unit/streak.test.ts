import { describe, expect, it } from 'vitest';
import { currentStreak, streakLabel } from '@/lib/streak';

const TODAY = '2026-11-18';

describe('currentStreak counts consecutive logged days ending today', () => {
  it('three days in a row, ending today, is a streak of 3', () => {
    expect(currentStreak(['2026-11-16', '2026-11-17', '2026-11-18'], TODAY)).toBe(3);
  });

  it('a single day logged today is a streak of 1', () => {
    expect(currentStreak([TODAY], TODAY)).toBe(1);
  });

  it('nothing logged is a streak of 0', () => {
    expect(currentStreak([], TODAY)).toBe(0);
  });

  it('a duplicate date counts once', () => {
    expect(currentStreak([TODAY, TODAY, '2026-11-17'], TODAY)).toBe(2);
  });

  it('crosses a month boundary', () => {
    expect(currentStreak(['2026-02-27', '2026-02-28', '2026-03-01'], '2026-03-01')).toBe(3);
  });
});

describe('a gap resets the count', () => {
  it('only the run after the last gap counts', () => {
    // Five logged days, but a gap on 2026-11-15 (not logged). Only the last three count.
    const logged = ['2026-11-12', '2026-11-13', '2026-11-14', '2026-11-16', '2026-11-17', TODAY];
    expect(currentStreak(logged, TODAY)).toBe(3);
  });

  it('a missed day yesterday breaks a run that ended before it', () => {
    expect(currentStreak(['2026-11-15', '2026-11-16', TODAY], TODAY)).toBe(1);
  });
});

describe('today not logged yet', () => {
  it('does not reset a streak that ends yesterday', () => {
    expect(currentStreak(['2026-11-16', '2026-11-17'], TODAY)).toBe(2);
  });

  it('is a streak of 0 when yesterday is not logged either', () => {
    expect(currentStreak(['2026-11-15', '2026-11-16'], TODAY)).toBe(0);
  });

  it('ignores a log dated after today', () => {
    expect(currentStreak(['2026-11-19', TODAY], TODAY)).toBe(1);
  });
});

describe('streakLabel words the streak for the client', () => {
  it('says no streak, one day, or a count of days', () => {
    expect(streakLabel(0)).toBe('No streak yet');
    expect(streakLabel(1)).toBe('1 day in a row');
    expect(streakLabel(12)).toBe('12 days in a row');
  });
});
