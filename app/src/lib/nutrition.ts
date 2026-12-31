// Nutrition arithmetic. Food values are per 100 g, as in the foods table. The database computes the same totals in
// meal_log_day_totals. This module serves the screens and the tests.

export type FoodValues = { kcal: number; proteinG: number; carbsG: number; fatG: number };
export type Macros = { kcal: number; protein: number; carbs: number; fat: number };

export const MAX_ITEM_GRAMS = 5000;

export function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

// Grams times the value per 100 g, over 100. Rounded to one decimal, as the database does.
export function itemMacros(grams: number, food: FoodValues): Macros {
  return {
    kcal: round1((grams * food.kcal) / 100),
    protein: round1((grams * food.proteinG) / 100),
    carbs: round1((grams * food.carbsG) / 100),
    fat: round1((grams * food.fatG) / 100),
  };
}

// The day's totals: the unrounded sums, rounded once at the end.
export function dayTotals(items: { grams: number; food: FoodValues }[]): Macros {
  const sum = items.reduce(
    (acc, item) => ({
      kcal: acc.kcal + (item.grams * item.food.kcal) / 100,
      protein: acc.protein + (item.grams * item.food.proteinG) / 100,
      carbs: acc.carbs + (item.grams * item.food.carbsG) / 100,
      fat: acc.fat + (item.grams * item.food.fatG) / 100,
    }),
    { kcal: 0, protein: 0, carbs: 0, fat: 0 },
  );
  return { kcal: round1(sum.kcal), protein: round1(sum.protein), carbs: round1(sum.carbs), fat: round1(sum.fat) };
}

// How a plan item's amount reads: "150 g", or "1 Qty" for a food counted without a gram weight.
export function planItemAmount(item: { grams: number | string | null; quantity?: number | string | null }): string {
  if (item.quantity != null) return `${Number(item.quantity)} Qty`;
  return `${Number(item.grams)} g`;
}

// Grams as typed: a number above 0, up to 5000, with at most one decimal place.
export function validateGrams(text: string): { ok: true; value: number } | { ok: false; error: string } {
  const trimmed = text.trim();
  if (trimmed === '') return { ok: false, error: 'Enter the grams.' };
  if (!/^\d+(\.\d)?$/.test(trimmed)) return { ok: false, error: 'Enter grams as a number, with at most one decimal place.' };
  const value = Number(trimmed);
  if (value <= 0) return { ok: false, error: 'Enter more than 0 grams.' };
  if (value > MAX_ITEM_GRAMS) return { ok: false, error: `Keep one item to ${MAX_ITEM_GRAMS} grams or less.` };
  return { ok: true, value };
}
