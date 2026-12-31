import { describe, expect, it } from 'vitest';
import { emptyDocument, menuTotals } from '@/lib/meal-plan/doc';
import { planTotals, targetDiffers } from '@/lib/meal-plan/plan-totals';
import { templateToClientPlan } from '@/lib/meal-plan/to-client-plan';
import type { Food, FoodLine, MealPlanTemplate } from '@/lib/meal-plan/types';

const food = (id: string, serving: Food['serving'], kcal: number, protein: number, carbs: number, fat: number): Food => ({
  id,
  name: id,
  category: 'Other',
  equivalents: [],
  serving,
  nutrition: { kcal, protein, carbs, fat, micros: {} },
});
const line = (foodId: string, amount: number, unit: string): FoodLine => ({ id: `${foodId}-${amount}`, foodId, name: foodId, amount, unit, clientSwaps: [] });

const foods = new Map(
  [
    food('bread', { amount: 100, unit: 'g', grams: 100 }, 272, 11, 50, 2.4),
    food('egg', { amount: 1, unit: 'serving' }, 69, 5, 0, 6),
    food('fruit', { amount: 1, unit: 'serving' }, 40, 0, 10, 0),
    food('bar', { amount: 40, unit: 'g', grams: 40 }, 200, 20, 16, 7), // values per 40 g, not per 100 g
  ].map((item) => [item.id, item]),
);

describe('planTotals', () => {
  it('adds grams and counted servings', () => {
    const totals = planTotals(
      [
        { food_id: 'bread', grams: 100, quantity: null },
        { food_id: 'egg', grams: null, quantity: 1 },
        { food_id: 'fruit', grams: null, quantity: '2.00' },
      ],
      foods,
    );
    expect(totals).toEqual({ kcal: 421, protein: 16, carbs: 70, fat: 8.4 });
  });

  it('reads grams against the food serving size', () => {
    expect(planTotals([{ food_id: 'bar', grams: 20, quantity: null }], foods).kcal).toBe(100);
  });

  it('skips a food that cannot be read', () => {
    expect(planTotals([{ food_id: 'gone', grams: 100, quantity: null }], foods).kcal).toBe(0);
  });

  it('gives every copied menu the calories its template shows', () => {
    const training = [{ id: 'm1', name: 'Breakfast', foods: [line('bread', 183.3, 'g'), line('egg', 3, 'serving'), line('bar', 60, 'g')] }];
    const rest = [{ id: 'm2', name: 'Breakfast', foods: [line('bread', 150, 'g'), line('fruit', 2, 'serving'), line('bar', 70, 'g')] }];
    const document = { ...emptyDocument(), mainMenuName: 'Training days', mainMenu: training, alternateMenus: [{ id: 'alt', name: 'Rest days', meals: rest }] };
    const template: MealPlanTemplate = { id: 't', name: 'Plan', planType: 'food', document, updatedAt: '2026-12-18T00:00:00Z' };
    const copy = templateToClientPlan(template, foods);
    if (!copy.ok) throw new Error(copy.error);

    const copied = [copy.plan, ...copy.plan.alternateMenus];
    const asRows = (menu: (typeof copied)[number]) =>
      menu.meals.flatMap((meal) => meal.items.map((item) => ({ food_id: item.food_id, grams: 'grams' in item ? item.grams : null, quantity: 'quantity' in item ? item.quantity : null })));
    expect(copied.map((menu) => Math.round(planTotals(asRows(menu), foods).kcal))).toEqual([training, rest].map((menu) => Math.round(menuTotals(menu, foods).kcal)));
    expect(copied.every((menu) => !targetDiffers(menu.kcal, planTotals(asRows(menu), foods).kcal))).toBe(true);
  });
});

describe('targetDiffers', () => {
  it('ignores rounding and flags a different target', () => {
    expect(targetDiffers(1610, 1609.6)).toBe(false);
    expect(targetDiffers(2000, 1610)).toBe(true);
  });
});
