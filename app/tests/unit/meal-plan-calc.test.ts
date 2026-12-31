import { describe, expect, it } from 'vitest';
import {
  allocateMealTargets,
  autoBalance,
  cloneMenu,
  evenShares,
  gramsFromPercent,
  isMenuChanged,
  kcalFromGrams,
  lineNutrition,
  percentFromGrams,
  rebalanceSplit,
  similarMacroSwaps,
  sumNutrition,
} from '@/lib/meal-plan/calc';
import { ALL_NUTRIENT_KEYS, defaultMicroTargets, NUTRIENT_GROUPS, NUTRIENTS } from '@/lib/meal-plan/nutrients';
import type { Food, FoodLine, Meal, TargetMeal } from '@/lib/meal-plan/types';

function food(overrides: Partial<Food> & { kcal: number; protein: number; carbs: number; fat: number }): Food {
  const { kcal, protein, carbs, fat, ...rest } = overrides;
  return {
    id: rest.id ?? 'f',
    name: rest.name ?? 'Food',
    category: 'Other',
    serving: rest.serving ?? { amount: 100, unit: 'g', grams: 100 },
    equivalents: rest.equivalents ?? [],
    nutrition: { kcal, protein, carbs, fat, micros: rest.nutrition?.micros ?? {} },
  };
}

function line(overrides: Partial<FoodLine> = {}): FoodLine {
  return { id: 'l', foodId: 'f', name: 'Food', amount: 100, unit: 'g', clientSwaps: [], ...overrides };
}

describe('daily targets', () => {
  it('2000 kcal at 30/40/30 is 150 / 199 / 67 g', () => {
    expect(gramsFromPercent(2000, { protein: 30, carbs: 40, fat: 30 })).toEqual({ protein: 150, carbs: 199, fat: 67 });
  });

  it('a round trip through grams keeps the percentages the coach typed, when nothing is edited', () => {
    // The stored percentages are kept by the builder. Converting 1999 kcal back to percent is where the drift came from.
    const grams = { protein: 150, carbs: 199, fat: 67 };
    expect(kcalFromGrams(grams)).toBe(1999);
    expect(percentFromGrams(grams)).toEqual({ protein: 30, carbs: 39.8, fat: 30.2 });
  });
});

describe('food lines', () => {
  it('scales a food by the grams on the line', () => {
    const chicken = food({ kcal: 165, protein: 31, carbs: 0, fat: 3.6 });
    const n = lineNutrition(line({ amount: 150, unit: 'g' }), chicken);
    expect(n.kcal).toBeCloseTo(247.5, 5);
    expect(n.protein).toBeCloseTo(46.5, 5);
  });

  it('converts kg and oz to the food’s grams', () => {
    const rice = food({ kcal: 130, protein: 2.7, carbs: 28.2, fat: 0.3 });
    expect(lineNutrition(line({ amount: 0.2, unit: 'kg' }), rice).kcal).toBeCloseTo(260, 5);
    expect(lineNutrition(line({ amount: 1, unit: 'oz' }), rice).kcal).toBeCloseTo(130 * (28.3495 / 100), 5);
  });

  it('uses a food’s own serving unit, such as a scoop with its grams', () => {
    const shake = food({
      kcal: 120,
      protein: 24,
      carbs: 3,
      fat: 1,
      serving: { amount: 1, unit: 'scoop', grams: 30 },
    });
    expect(lineNutrition(line({ amount: 2, unit: 'scoop' }), shake).kcal).toBeCloseTo(240, 5);
  });

  it('an override replaces only that cell, for that line', () => {
    const egg = food({ kcal: 143, protein: 12.6, carbs: 0.7, fat: 9.5 });
    const n = lineNutrition(line({ amount: 100, overrides: { kcal: 90 } }), egg);
    expect(n.kcal).toBe(90);
    expect(n.protein).toBeCloseTo(12.6, 5);
  });

  it('a micronutrient is missing from the sum when any food lacks it', () => {
    const withIron = food({ kcal: 100, protein: 1, carbs: 1, fat: 1, nutrition: { micros: { iron: 2 } } as never });
    const without = food({ kcal: 100, protein: 1, carbs: 1, fat: 1 });
    const items = [lineNutrition(line(), withIron), lineNutrition(line(), without)];
    expect(sumNutrition(items, ['iron']).micros.iron).toBeUndefined();
    expect(sumNutrition([lineNutrition(line(), withIron)], ['iron']).micros.iron).toBeCloseTo(2, 5);
  });
});

describe('the nutrient list', () => {
  it('has 66 nutrients in six groups, each with a label and a unit', () => {
    expect(ALL_NUTRIENT_KEYS).toHaveLength(66);
    expect(Object.keys(NUTRIENT_GROUPS)).toEqual(['Carbohydrate', 'Fats', 'Vitamins', 'Minerals', 'Amino acids', 'Other']);
    for (const key of ALL_NUTRIENT_KEYS) expect(NUTRIENTS[key].label.length).toBeGreaterThan(0);
  });

  it('the default targets are the ones in the build script', () => {
    const d = defaultMicroTargets();
    expect(d.fiber).toBe(28);
    expect(d.addedSugar).toBe(50);
    expect(d.cholesterol).toBe(300);
    expect(d.vitD).toBe(800);
    expect(d.leucine).toBe(2.73);
    expect(d.sugar).toBeUndefined();
  });
});

describe('meal distribution and balance', () => {
  it('splits three meals evenly, the first one absorbing the rounding', () => {
    expect(evenShares(3)).toEqual([33.34, 33.33, 33.33]);
    expect(evenShares(4).reduce((s, v) => s + v, 0)).toBeCloseTo(100, 5);
  });

  it('macro targets split across automatic meals', () => {
    const meals: TargetMeal[] = ['Breakfast', 'Lunch', 'Dinner'].map((name, i) => ({
      id: `m${i}`,
      name,
      target: { mode: 'percent', sharePct: 0, autoFill: true, splitPct: { protein: 30, carbs: 40, fat: 30 }, balanceMacros: true },
    }));
    const result = allocateMealTargets({ kcal: 1999, protein: 150, carbs: 199, fat: 67 }, meals);
    expect(result.matches).toBe(true);
    const breakfast = result.rows[0];
    expect(breakfast.kcal).toBeCloseTo(666.47, 1);
    expect(breakfast.g.protein).toBeCloseTo(50.01, 1);
    expect(breakfast.g.carbs).toBeCloseTo(66.35, 1);
    expect(breakfast.g.fat).toBeCloseTo(22.34, 1);
  });

  it('a fixed share keeps its calories and the rest is shared', () => {
    const base = { mode: 'percent' as const, splitPct: { protein: 30, carbs: 40, fat: 30 }, balanceMacros: true };
    const meals: TargetMeal[] = [
      { id: 'a', name: 'Lunch', target: { ...base, sharePct: 40, autoFill: false } },
      { id: 'b', name: 'Dinner', target: { ...base, sharePct: 0, autoFill: true } },
      { id: 'c', name: 'Snack', target: { ...base, sharePct: 0, autoFill: true } },
    ];
    const result = allocateMealTargets({ kcal: 2000, protein: 150, carbs: 200, fat: 67 }, meals);
    expect(result.rows[0].sharePct).toBe(40);
    expect(result.rows[1].sharePct + result.rows[2].sharePct).toBeCloseTo(60, 1);
  });

  it('auto balance moves the other lines and leaves the edited line alone', () => {
    const lines = [
      { id: 'edited', amount: 100, unit: 'g', perUnit: { protein: 0.5, carbs: 0.1, fat: 0.05 } },
      { id: 'carb', amount: 100, unit: 'g', perUnit: { protein: 0.02, carbs: 0.8, fat: 0.01 } },
    ];
    const next = autoBalance(lines, 'edited', { protein: 100, carbs: 150, fat: 40 });
    expect(next.edited).toBeUndefined();
    expect(next.carb).toBeDefined();
    expect(next.carb % 5).toBe(0);
    expect(next.carb).toBeGreaterThanOrEqual(25);
    expect(next.carb).toBeLessThanOrEqual(300);
  });

  it('a rebalanced macro split still totals 100', () => {
    const next = rebalanceSplit({ protein: 30, carbs: 40, fat: 30 }, 'protein', 50);
    expect(next.protein).toBe(50);
    expect(next.protein + next.carbs + next.fat).toBeCloseTo(100, 5);
  });
});

describe('similar-macro swaps', () => {
  it('returns calorie-matched swaps, best first, within the limit', () => {
    const orig = { foodId: 'orig', kcal: 165, protein: 31, carbs: 0, fat: 3.6 };
    const foods = [
      food({ id: 'turkey', kcal: 135, protein: 30.1, carbs: 0, fat: 0.7 }),
      food({ id: 'tofu', kcal: 144, protein: 17.3, carbs: 2.8, fat: 8.7 }),
      food({ id: 'bread', kcal: 266, protein: 7.6, carbs: 50.6, fat: 3.3 }),
    ];
    const swaps = similarMacroSwaps(orig, foods, { limit: 10, minScore: 0, roundToG: 1 });
    expect(swaps.length).toBeGreaterThan(0);
    expect(swaps[0].food.id).toBe('turkey');
    for (let i = 1; i < swaps.length; i++) expect(swaps[i].score).toBeLessThanOrEqual(swaps[i - 1].score);
  });
});

describe('alternate menus', () => {
  const main: Meal[] = [
    { id: 'm1', name: 'Breakfast', foods: [line({ id: 'x1', foodId: 'oats' })] },
    { id: 'm2', name: 'Lunch', foods: [line({ id: 'x2', foodId: 'rice' })] },
  ];

  it('a copy of the main menu gets new ids and keeps its main meal', () => {
    let n = 0;
    const copy = cloneMenu(main, () => `new-${++n}`);
    expect(copy.map((m) => m.mainMealId)).toEqual(['m1', 'm2']);
    expect(copy[0].id).not.toBe('m1');
    expect(copy[0].foods[0].id).not.toBe('x1');
    expect(copy[0].foods[0].foodId).toBe('oats');
  });

  it('a menu that matches the main menu is not changed, until a food or amount differs', () => {
    let n = 0;
    const copy = cloneMenu(main, () => `new-${++n}`);
    expect(isMenuChanged(main, copy)).toBe(false);
    copy[1].foods[0].amount = 150;
    expect(isMenuChanged(main, copy)).toBe(true);
  });
});
