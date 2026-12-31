import { describe, expect, it } from 'vitest';
import { amountLabel, dayTotals, itemFactor, mealExtras, mealTicks, nextMealDone, planFood, tickedFoods, type PlanFoodRow, type PlanMeal } from '@/lib/meal-plan-day';

const chicken: PlanFoodRow = {
  name: 'Chicken breast',
  brand: null,
  kcal: 165,
  protein_g: 31,
  carbs_g: 0,
  fat_g: 3.6,
  fiber_g: 0,
  serving_amount: 100,
  serving_unit: 'g',
  micros: { sodium: 74, potassium: 256 },
};
const egg: PlanFoodRow = { ...chicken, name: 'Whole egg', kcal: 72, protein_g: 6.3, carbs_g: 0.4, fat_g: 4.8, fiber_g: null, serving_amount: 1, serving_unit: 'egg', micros: {} };

describe('one food of the plan', () => {
  it('scales grams per 100 g and a quantity per the food serving', () => {
    expect(itemFactor({ grams: 150, quantity: null }, chicken)).toBe(1.5);
    expect(itemFactor({ grams: null, quantity: 2 }, egg)).toBe(2);
    expect(itemFactor({ grams: null, quantity: 2 }, { serving_amount: 0 })).toBe(0);
  });

  it('labels the amount in grams or in the food serving unit', () => {
    expect(amountLabel({ grams: '150.0', quantity: null }, chicken)).toBe('150 g');
    expect(amountLabel({ grams: null, quantity: '2.00' }, egg)).toBe('2 egg');
    expect(amountLabel({ grams: null, quantity: 1 }, null)).toBe('1 serving');
  });

  it('works out macros, fiber and the minerals it has, and leaves missing ones empty', () => {
    const food = planFood({ id: 'a', grams: 150, quantity: null, position: 0, foods: chicken });
    expect(food.macros).toEqual({ kcal: 247.5, protein_g: 46.5, carbs_g: 0, fat_g: 5.4 });
    expect([food.fiber_g, food.sodium_mg, food.potassium_mg]).toEqual([0, 111, 384]);
    const eggs = planFood({ id: 'b', grams: null, quantity: 2, position: 1, foods: egg });
    expect(eggs.amount).toBe('2 egg');
    expect(eggs.macros.kcal).toBe(144);
    expect([eggs.fiber_g, eggs.sodium_mg, eggs.potassium_mg]).toEqual([null, null, null]);
  });
});

const meal = (id: string, foods: [string, number][]): PlanMeal => ({
  id,
  name: id,
  foods: foods.map(([foodId, kcal]) => ({ id: foodId, name: foodId, brand: null, amount: '1 g', macros: { kcal, protein_g: kcal / 10, carbs_g: 0, fat_g: 0 }, fiber_g: 1, sodium_mg: null, potassium_mg: 2 })),
});

describe('ticks', () => {
  const lunch = meal('lunch', [['a', 300], ['b', 200]]);
  const dinner = meal('dinner', [['c', 500]]);

  it('a meal is none, some or all eaten, and its circle ticks the rest or clears it', () => {
    expect(mealTicks(lunch, new Set())).toEqual({ eaten: 0, total: 2, state: 'none' });
    expect(mealTicks(lunch, new Set(['a']))).toEqual({ eaten: 1, total: 2, state: 'some' });
    expect(mealTicks(lunch, new Set(['a', 'b'])).state).toBe('all');
    expect(mealTicks({ foods: [] }, new Set()).state).toBe('none');
    expect([nextMealDone('none'), nextMealDone('some'), nextMealDone('all')]).toEqual([true, true, false]);
  });

  it('a meal marked complete before food ticks counts all its foods', () => {
    expect([...tickedFoods([lunch, dinner], ['a'], ['dinner'])].sort()).toEqual(['a', 'c']);
  });

  it('the day total counts every food, and eaten counts only ticked foods, partly eaten meals included', () => {
    const { total, eaten } = dayTotals([lunch, dinner], new Set(['b', 'c']));
    expect(total.kcal).toBe(1000);
    expect(eaten.kcal).toBe(700);
    expect(eaten.protein_g).toBe(70);
  });

  it('a meal shows fiber or a mineral only when every food has it', () => {
    expect(mealExtras(lunch.foods)).toEqual({ fiber_g: 2, sodium_mg: null, potassium_mg: 4 });
    expect(mealExtras([])).toEqual({ fiber_g: null, sodium_mg: null, potassium_mg: null });
  });
});
