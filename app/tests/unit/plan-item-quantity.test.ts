import { describe, expect, it } from 'vitest';
import { quantityMacros } from '@/lib/food-diary';
import { planItemAmount } from '@/lib/nutrition';

describe('planItemAmount', () => {
  it('reads grams as "g"', () => {
    expect(planItemAmount({ grams: 150, quantity: null })).toBe('150 g');
  });

  it('reads a counted item as "Qty"', () => {
    expect(planItemAmount({ grams: null, quantity: 1 })).toBe('1 Qty');
  });

  it('accepts the numeric strings the database can return', () => {
    expect(planItemAmount({ grams: null, quantity: '2.50' })).toBe('2.5 Qty');
    expect(planItemAmount({ grams: '120.0' })).toBe('120 g');
  });
});

describe('quantityMacros', () => {
  const perServing = { kcal: 70, protein_g: 6, carbs_g: 0.5, fat_g: 5 };

  it('scales the per-serving values by the quantity', () => {
    expect(quantityMacros(2, 1, perServing)).toEqual({ kcal: 140, protein_g: 12, carbs_g: 1, fat_g: 10 });
  });

  it('divides by the serving amount when a serving is more than one', () => {
    expect(quantityMacros(3, 2, perServing)).toEqual({ kcal: 105, protein_g: 9, carbs_g: 0.8, fat_g: 7.5 });
  });

  it('gives zero when the serving amount is missing', () => {
    expect(quantityMacros(2, 0, perServing)).toEqual({ kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 });
  });
});
