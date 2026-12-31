import { describe, expect, it } from 'vitest';
import { macroSplit, shareOfDay, wholePercents } from '@/lib/meal-plan/macro-split';

describe('wholePercents', () => {
  it('adds up to 100 by giving the leftover to the largest remainders', () => {
    expect(wholePercents([1, 1, 1])).toEqual([34, 33, 33]);
    // 32.41 · 51.39 · 16.20: protein has the largest remainder, so it takes the leftover point.
    expect(wholePercents([396, 628, 198])).toEqual([33, 51, 16]);
  });

  it('fills a gap of two points, not just one', () => {
    // 32.56 · 51.55 · 15.89 floor to 32 · 51 · 15 (98): fat and protein have the largest remainders.
    expect(wholePercents([396.4, 627.6, 193.5])).toEqual([33, 51, 16]);
    expect(wholePercents([1, 1, 1, 1, 1, 1, 1]).reduce((s, v) => s + v, 0)).toBe(100);
  });

  it('is all zero when there is nothing to share', () => {
    expect(wholePercents([0, 0, 0])).toEqual([0, 0, 0]);
  });
});

describe('macroSplit', () => {
  it('turns grams into calories at 4, 4 and 9 per gram and shares them out', () => {
    const split = macroSplit({ kcal: 1249, protein: 99, carbs: 157, fat: 22 });
    expect(split.map(({ key, grams, kcal, pct }) => ({ key, grams, kcal, pct }))).toEqual([
      { key: 'protein', grams: 99, kcal: 396, pct: 33 },
      { key: 'carbs', grams: 157, kcal: 628, pct: 51 },
      { key: 'fat', grams: 22, kcal: 198, pct: 16 },
    ]);
  });

  it('places the macros end to end around the circle', () => {
    const split = macroSplit({ kcal: 400, protein: 25, carbs: 25, fat: 0 });
    expect(split.map((s) => [s.from, s.to])).toEqual([
      [0, 0.5],
      [0.5, 1],
      [1, 1],
    ]);
  });

  it('gives empty shares for a plan with no foods', () => {
    const split = macroSplit({ kcal: 0, protein: 0, carbs: 0, fat: 0 });
    expect(split.every((s) => s.kcal === 0 && s.pct === 0 && s.to - s.from === 0)).toBe(true);
  });

  it('treats a negative or missing amount as zero', () => {
    const split = macroSplit({ kcal: 100, protein: -5, carbs: Number.NaN, fat: 10 });
    expect(split.map((s) => s.pct)).toEqual([0, 0, 100]);
  });
});

describe('shareOfDay', () => {
  it('is the meal over the day, in whole percent', () => {
    expect(shareOfDay(425, 1249)).toBe(34);
    expect(shareOfDay(100, 0)).toBe(0);
  });
});
