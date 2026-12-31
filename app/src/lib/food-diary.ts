// The food diary (build phase C6, first slice): meals, per-item totals, and the daily water count.
// Food macros in the library are per 100 g; an item's totals are its grams over 100 times those.

export const MEALS = ['breakfast', 'lunch', 'dinner', 'snack', 'other'] as const;
export type Meal = (typeof MEALS)[number];

export const MEAL_LABEL: Record<Meal, string> = {
  breakfast: 'Breakfast',
  lunch: 'Lunch',
  dinner: 'Dinner',
  snack: 'Snacks',
  other: 'Other',
};

export const WATER_TARGET_CUPS = 10;
export const WATER_MAX_CUPS = 30;

export function isMeal(value: string): value is Meal {
  return (MEALS as readonly string[]).includes(value);
}

export type Macros = { kcal: number; protein_g: number; carbs_g: number; fat_g: number };

// The macros of one item: its grams of a library food, rounded to one decimal like the database totals.
export function itemMacros(grams: number, per100g: Macros): Macros {
  const scale = (value: number) => Math.round((grams * value) / 100 * 10) / 10;
  return {
    kcal: scale(per100g.kcal),
    protein_g: scale(per100g.protein_g),
    carbs_g: scale(per100g.carbs_g),
    fat_g: scale(per100g.fat_g),
  };
}

// The macros of a counted plan item ("Qty"). A food's values are per its serving, so a quantity scales them by
// quantity / serving amount. Rounded to one decimal like itemMacros.
export function quantityMacros(quantity: number, servingAmount: number, perServing: Macros): Macros {
  const factor = servingAmount > 0 ? quantity / servingAmount : 0;
  const scale = (value: number) => Math.round(value * factor * 10) / 10;
  return {
    kcal: scale(perServing.kcal),
    protein_g: scale(perServing.protein_g),
    carbs_g: scale(perServing.carbs_g),
    fat_g: scale(perServing.fat_g),
  };
}

export function sumMacros(rows: Macros[]): Macros {
  return rows.reduce(
    (total, row) => ({
      kcal: Math.round((total.kcal + row.kcal) * 10) / 10,
      protein_g: Math.round((total.protein_g + row.protein_g) * 10) / 10,
      carbs_g: Math.round((total.carbs_g + row.carbs_g) * 10) / 10,
      fat_g: Math.round((total.fat_g + row.fat_g) * 10) / 10,
    }),
    { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 },
  );
}

// How far a total is toward its target, as a whole percent capped at 100 for the bar. No target gives 0.
export function percentOf(total: number, target: number | null): number {
  if (target === null || target <= 0) return 0;
  return Math.min(100, Math.round((total / target) * 100));
}
