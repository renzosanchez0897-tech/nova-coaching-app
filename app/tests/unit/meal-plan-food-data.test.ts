import { describe, expect, it } from 'vitest';
import { foodFromRow, gramsFromNote, parseLabel, validateFoodInput, type FoodRow } from '@/lib/meal-plan/food-data';

function row(overrides: Partial<FoodRow> = {}): FoodRow {
  return {
    id: 'f1',
    name: 'Rolled oats',
    brand: null,
    food_type: null,
    flavor: null,
    category: 'Breakfast Cereals',
    owner_account_id: null,
    serving_amount: 100,
    serving_unit: 'g',
    kcal: 389,
    protein_g: 16.9,
    carbs_g: 66.3,
    fat_g: 6.9,
    fiber_g: 10.6,
    micros: {},
    link: null,
    notes: null,
    food_servings: [],
    ...overrides,
  };
}

describe('turning a food row into a food', () => {
  it('a starter food keeps its category and its per-100 g serving', () => {
    const food = foodFromRow(row());
    expect(food.category).toBe('Breakfast Cereals');
    expect(food.serving).toEqual({ amount: 100, unit: 'g', grams: 100 });
    expect(food.nutrition.kcal).toBe(389);
    expect(food.nutrition.micros.fiber).toBe(10.6);
    expect(food.ownerId).toBeUndefined();
  });

  it('a coach’s own food is in My Foods', () => {
    const food = foodFromRow(row({ owner_account_id: 'acct', category: null }));
    expect(food.category).toBe('My Foods');
    expect(food.ownerId).toBe('acct');
  });

  it('a serving in scoops takes its grams from the matching equivalent', () => {
    const food = foodFromRow(
      row({
        serving_amount: 1,
        serving_unit: 'scoop',
        food_servings: [{ label: '1 scoop', grams: 30, is_default: true }],
      }),
    );
    expect(food.serving.grams).toBe(30);
    expect(food.equivalents).toEqual([{ qty: 1, unit: 'scoop', grams: 30 }]);
  });

  it('keeps only known micronutrients with numbers as values', () => {
    const food = foodFromRow(row({ micros: { iron: 2.7, bogus: 1, sodium: 'lots' } }));
    expect(food.nutrition.micros.iron).toBe(2.7);
    expect((food.nutrition.micros as Record<string, unknown>).bogus).toBeUndefined();
    expect(food.nutrition.micros.sodium).toBeUndefined();
  });

  it('reads a label into its quantity and unit', () => {
    expect(parseLabel('1 large')).toEqual({ qty: 1, unit: 'large' });
    expect(parseLabel('slice')).toEqual({ qty: 1, unit: 'slice' });
    expect(parseLabel('2.5 tbsp')).toEqual({ qty: 2.5, unit: 'tbsp' });
  });
});

describe('a coach’s new food', () => {
  it('needs only a name, and defaults the serving to 100 g and the macros to zero', () => {
    const result = validateFoodInput({ name: 'Home-made granola' });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.servingAmount).toBe(100);
      expect(result.value.servingUnit).toBe('g');
      expect(result.value.kcal).toBe(0);
    }
  });

  it('refuses a food with no name', () => {
    expect(validateFoodInput({ name: '   ' }).ok).toBe(false);
  });

  it('refuses a link that is not http or https', () => {
    expect(validateFoodInput({ name: 'X', link: 'javascript:alert(1)' }).ok).toBe(false);
    expect(validateFoodInput({ name: 'X', link: 'not a link' }).ok).toBe(false);
    expect(validateFoodInput({ name: 'X', link: 'https://example.com/label' }).ok).toBe(true);
  });

  it('an empty macro is zero, and a negative one is refused', () => {
    const empty = validateFoodInput({ name: 'X', protein: '' });
    expect(empty.ok && empty.value.protein).toBe(0);
    expect(validateFoodInput({ name: 'X', kcal: -5 }).ok).toBe(false);
  });

  it('an equivalent needs grams, from its note or its own field', () => {
    expect(validateFoodInput({ name: 'X', equivalents: [{ qty: 1, unit: 'scoop', note: 'no grams' }] }).ok).toBe(false);
    const ok = validateFoodInput({ name: 'X', equivalents: [{ qty: 1, unit: 'scoop', note: '= 30 g' }] });
    expect(ok.ok && ok.value.equivalents[0].grams).toBe(30);
  });

  it('reads grams from a note in either spacing', () => {
    expect(gramsFromNote('= 30 g')).toBe(30);
    expect(gramsFromNote('=30g')).toBe(30);
    expect(gramsFromNote('about a spoon')).toBeNull();
  });
});
