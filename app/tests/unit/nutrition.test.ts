import { describe, expect, it } from 'vitest';
import { dayTotals, itemMacros, validateGrams, type FoodValues } from '@/lib/nutrition';

// Starter food values, per 100 g, from the bundle's seed.
const chicken: FoodValues = { kcal: 165, proteinG: 31.0, carbsG: 0.0, fatG: 3.6 };
const rice: FoodValues = { kcal: 130, proteinG: 2.7, carbsG: 28.2, fatG: 0.3 };

describe('grams times kcal per 100 g, over 100', () => {
  it('100 g of chicken breast is 165 kcal, 31 g protein, 0 g carbs and 3.6 g fat', () => {
    expect(itemMacros(100, chicken)).toEqual({ kcal: 165, protein: 31, carbs: 0, fat: 3.6 });
  });

  it('250 g of chicken breast is 412.5 kcal', () => {
    expect(itemMacros(250, chicken).kcal).toBe(412.5);
  });

  it('rounds to one decimal place, the same as the database', () => {
    expect(itemMacros(33.3, rice).carbs).toBe(9.4);
  });
});

describe('the day totals', () => {
  it('sums the items: 100 g chicken and 200 g rice is 425 kcal', () => {
    const totals = dayTotals([
      { grams: 100, food: chicken },
      { grams: 200, food: rice },
    ]);
    expect(totals).toEqual({ kcal: 425, protein: 36.4, carbs: 56.4, fat: 4.2 });
  });

  it('is all zero for a day with no items', () => {
    expect(dayTotals([])).toEqual({ kcal: 0, protein: 0, carbs: 0, fat: 0 });
  });
});

describe('grams must be above zero', () => {
  it('accepts a whole number and one decimal place', () => {
    expect(validateGrams('100')).toEqual({ ok: true, value: 100 });
    expect(validateGrams(' 28.3 ')).toEqual({ ok: true, value: 28.3 });
  });

  it('refuses zero and negative grams', () => {
    expect(validateGrams('0')).toEqual({ ok: false, error: 'Enter more than 0 grams.' });
    expect(validateGrams('0.0').ok).toBe(false);
    expect(validateGrams('-5').ok).toBe(false);
  });

  it('refuses a blank value, text, two decimal places, and more than 5000 grams', () => {
    expect(validateGrams('').ok).toBe(false);
    expect(validateGrams('abc').ok).toBe(false);
    expect(validateGrams('1.25').ok).toBe(false);
    expect(validateGrams('5000').ok).toBe(true);
    expect(validateGrams('5000.1').ok).toBe(false);
  });
});
