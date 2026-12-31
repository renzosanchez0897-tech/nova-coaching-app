import { describe, expect, it } from 'vitest';
import { isMeal, itemMacros, percentOf, sumMacros } from '@/lib/food-diary';

const oats = { kcal: 389, protein_g: 16.9, carbs_g: 66.3, fat_g: 6.9 };

describe('food diary totals', () => {
  it('works out an item from its grams over 100 g of the food', () => {
    expect(itemMacros(50, oats)).toEqual({ kcal: 194.5, protein_g: 8.5, carbs_g: 33.2, fat_g: 3.5 });
  });

  it('adds the items of a day, rounded to one decimal', () => {
    const day = sumMacros([itemMacros(50, oats), itemMacros(100, { kcal: 52, protein_g: 0.3, carbs_g: 14, fat_g: 0.2 })]);
    expect(day).toEqual({ kcal: 246.5, protein_g: 8.8, carbs_g: 47.2, fat_g: 3.7 });
  });

  it('gives an empty day zero', () => {
    expect(sumMacros([])).toEqual({ kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 });
  });

  it('shows progress toward a target, capped at 100, and nothing with no target', () => {
    expect(percentOf(1000, 2000)).toBe(50);
    expect(percentOf(2500, 2000)).toBe(100);
    expect(percentOf(100, null)).toBe(0);
    expect(percentOf(100, 0)).toBe(0);
  });

  it('accepts the five meals and refuses anything else', () => {
    expect(isMeal('breakfast')).toBe(true);
    expect(isMeal('other')).toBe(true);
    expect(isMeal('brunch')).toBe(false);
  });
});
