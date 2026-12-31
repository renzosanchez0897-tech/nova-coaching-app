// What the foods of a client's plan add up to. It uses the builder's own line calculation, so a menu shows the same calories
// on the client's Nutrition tab as it does in the meal plan template it was copied from.
import { lineNutrition } from './calc';
import type { MacroTotals } from './macro-split';
import type { Food } from './types';

// An item is grams, or a count ("Qty") of the food's own serving.
export type PlanItem = { food_id: string; grams: number | string | null; quantity: number | string | null };

// A target this close to the foods' calories is the same number: copying rounds each food to 0.1 g.
const SAME_KCAL = 5;

/** The unrounded totals of the items. A food that can no longer be read counts as nothing. */
export function planTotals(items: PlanItem[], foods: ReadonlyMap<string, Food>): MacroTotals {
  const total: MacroTotals = { kcal: 0, protein: 0, carbs: 0, fat: 0 };
  for (const item of items) {
    const food = foods.get(item.food_id);
    if (!food) continue;
    const counted = item.quantity !== null;
    const amount = Number(counted ? item.quantity : item.grams) || 0;
    const line = { id: '', foodId: food.id, name: food.name, amount, unit: counted ? food.serving.unit : 'g', clientSwaps: [] };
    const nutrition = lineNutrition(line, food);
    total.kcal += nutrition.kcal;
    total.protein += nutrition.protein;
    total.carbs += nutrition.carbs;
    total.fat += nutrition.fat;
  }
  return total;
}

/** True when the client's daily target is not what the foods add up to, as on a plan copied with its own target. */
export function targetDiffers(targetKcal: number, foodsKcal: number): boolean {
  return Math.abs(targetKcal - foodsKcal) > SAME_KCAL;
}
