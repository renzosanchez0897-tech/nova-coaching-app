// The client's meal plan for one day (client app phase 3): each food's amount and nutrition, whether a meal is eaten,
// and what the ticked foods add up to. Pure, so it is tested directly (tests/unit/meal-plan-day.test.ts).
import type { Macros } from './food-diary';

const round1 = (n: number) => Math.round(n * 10) / 10;

export type PlanFoodRow = {
  name: string;
  brand: string | null;
  kcal: number | string;
  protein_g: number | string;
  carbs_g: number | string;
  fat_g: number | string;
  fiber_g: number | string | null;
  serving_amount: number | string;
  serving_unit: string;
  micros: unknown;
};

export type PlanItemRow = { id: string; grams: number | string | null; quantity: number | string | null; position: number; foods: PlanFoodRow | null };

// Fiber, sodium and potassium are null when the food has no value for them.
export type Extras = { fiber_g: number | null; sodium_mg: number | null; potassium_mg: number | null };

export type PlanFood = { id: string; name: string; brand: string | null; amount: string; macros: Macros } & Extras;
export type PlanMeal = { id: string; name: string; foods: PlanFood[] };

export type MealTicks = { eaten: number; total: number; state: 'none' | 'some' | 'all' };

const num = (v: number | string | null | undefined) => (v === null || v === undefined || v === '' ? null : Number(v));
const plain = (n: number) => String(round1(n));

/**
 * How much of the food's stored values one item is. Grams count per 100 g and a quantity counts the food's own serving,
 * the same rule Home and the Daily Log use (client-diet.ts planItemMacros).
 */
export function itemFactor(item: Pick<PlanItemRow, 'grams' | 'quantity'>, food: Pick<PlanFoodRow, 'serving_amount'>): number {
  const quantity = num(item.quantity);
  if (quantity !== null) {
    const serving = num(food.serving_amount) ?? 0;
    return serving > 0 ? quantity / serving : 0;
  }
  return (num(item.grams) ?? 0) / 100;
}

/** The amount chip: "150 g", or a count of the food's serving such as "2 egg" or "1 serving". */
export function amountLabel(item: Pick<PlanItemRow, 'grams' | 'quantity'>, food: Pick<PlanFoodRow, 'serving_unit'> | null): string {
  const quantity = num(item.quantity);
  if (quantity !== null) return `${plain(quantity)} ${food?.serving_unit ?? 'serving'}`;
  return `${plain(num(item.grams) ?? 0)} g`;
}

function micro(micros: unknown, key: 'sodium' | 'potassium'): number | null {
  if (!micros || typeof micros !== 'object' || Array.isArray(micros)) return null;
  const value = (micros as Record<string, unknown>)[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function planFood(item: PlanItemRow): PlanFood {
  const food = item.foods;
  if (!food) {
    return { id: item.id, name: 'Food', brand: null, amount: amountLabel(item, null), macros: { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 }, fiber_g: null, sodium_mg: null, potassium_mg: null };
  }
  const factor = itemFactor(item, food);
  const scale = (value: number | null) => (value === null ? null : round1(value * factor));
  return {
    id: item.id,
    name: food.name,
    brand: food.brand,
    amount: amountLabel(item, food),
    macros: {
      kcal: scale(num(food.kcal)) ?? 0,
      protein_g: scale(num(food.protein_g)) ?? 0,
      carbs_g: scale(num(food.carbs_g)) ?? 0,
      fat_g: scale(num(food.fat_g)) ?? 0,
    },
    fiber_g: scale(num(food.fiber_g)),
    sodium_mg: scale(micro(food.micros, 'sodium')),
    potassium_mg: scale(micro(food.micros, 'potassium')),
  };
}

export function sumFoods(foods: Pick<PlanFood, 'macros'>[]): Macros {
  const total = { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 };
  for (const { macros } of foods) {
    total.kcal += macros.kcal;
    total.protein_g += macros.protein_g;
    total.carbs_g += macros.carbs_g;
    total.fat_g += macros.fat_g;
  }
  return { kcal: round1(total.kcal), protein_g: round1(total.protein_g), carbs_g: round1(total.carbs_g), fat_g: round1(total.fat_g) };
}

/** A meal's fiber, sodium and potassium, each only when every food in the meal has a value for it. */
export function mealExtras(foods: Extras[]): Extras {
  const sum = (key: keyof Extras) => (foods.length > 0 && foods.every((food) => food[key] !== null) ? round1(foods.reduce((s, food) => s + (food[key] ?? 0), 0)) : null);
  return { fiber_g: sum('fiber_g'), sodium_mg: sum('sodium_mg'), potassium_mg: sum('potassium_mg') };
}

export function mealTicks(meal: Pick<PlanMeal, 'foods'>, ticked: ReadonlySet<string>): MealTicks {
  const total = meal.foods.length;
  const eaten = meal.foods.filter((food) => ticked.has(food.id)).length;
  return { eaten, total, state: total > 0 && eaten === total ? 'all' : eaten > 0 ? 'some' : 'none' };
}

/**
 * The foods ticked for the day. A meal marked complete before foods could be ticked one by one has no food rows, so all
 * its foods count as ticked.
 */
export function tickedFoods(meals: PlanMeal[], itemRows: string[], completeMeals: string[]): Set<string> {
  const ticked = new Set(itemRows);
  const complete = new Set(completeMeals);
  for (const meal of meals) {
    if (complete.has(meal.id)) for (const food of meal.foods) ticked.add(food.id);
  }
  return ticked;
}

/** The day's total from every food, and what the ticked foods add up to. A partly eaten meal counts its ticked foods. */
export function dayTotals(meals: PlanMeal[], ticked: ReadonlySet<string>): { total: Macros; eaten: Macros } {
  const foods = meals.flatMap((meal) => meal.foods);
  return { total: sumFoods(foods), eaten: sumFoods(foods.filter((food) => ticked.has(food.id))) };
}

/** Ticking a meal's circle: a fully eaten meal is unticked, anything else is ticked in full. */
export function nextMealDone(state: MealTicks['state']): boolean {
  return state !== 'all';
}
