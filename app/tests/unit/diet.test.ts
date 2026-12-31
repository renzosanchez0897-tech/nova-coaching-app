import { describe, expect, it } from 'vitest';
import { calorieStatus, mealsProgress, ringPercent } from '@/lib/diet';

describe('the ring percent', () => {
  it('is the share of the target reached, rounded', () => {
    expect(ringPercent(1000, 2000)).toBe(50);
    expect(ringPercent(1333, 2000)).toBe(67);
  });

  it('is capped at 100, never below 0, and 0 with no target', () => {
    expect(ringPercent(2600, 2000)).toBe(100);
    expect(ringPercent(-5, 2000)).toBe(0);
    expect(ringPercent(500, null)).toBe(0);
    expect(ringPercent(500, 0)).toBe(0);
  });
});

describe('the calorie status', () => {
  it('says what is left, how far over, or that the target is reached', () => {
    expect(calorieStatus(1240, 2000)).toEqual({ kind: 'left', amount: 760 });
    expect(calorieStatus(2140, 2000)).toEqual({ kind: 'over', amount: 140 });
    expect(calorieStatus(2000, 2000)).toEqual({ kind: 'reached', amount: 0 });
  });

  it('has no status without a target', () => {
    expect(calorieStatus(800, null)).toEqual({ kind: 'none', amount: 0 });
  });
});

describe('the meal progress line', () => {
  it('counts the meals that are complete, in words', () => {
    expect(mealsProgress(2, 4)).toBe('2 of 4 meals complete');
    expect(mealsProgress(0, 1)).toBe('0 of 1 meal complete');
    expect(mealsProgress(0, 0)).toBe('No meals in the plan yet');
  });
});
