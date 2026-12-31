// Section 16 of the build script: the calculations for the meal plan builder. Pure functions, no I/O, so the same code runs
// in the browser and on the server, and it is tested directly (tests/unit/meal-plan-calc.test.ts).
import { ALL_NUTRIENT_KEYS, type NutrientKey } from './nutrients';
import type { Food, FoodLine, Macro, Macros, Meal, MealTarget, Nutrition, TargetMeal } from './types';

const KCAL_PER_G: Macros = { protein: 4, carbs: 4, fat: 9 };
const MASS_TO_G: Record<string, number> = { g: 1, kg: 1000, mg: 0.001, oz: 28.3495, lb: 453.592 };
export const r = (n: number, dp = 2) => Math.round(n * 10 ** dp) / 10 ** dp;

/* ---------- Daily targets ---------- */

export function gramsFromPercent(kcal: number, pct: Macros): Macros {
  const protein = Math.round((kcal * pct.protein) / 100 / 4);
  const fat = Math.round((kcal * pct.fat) / 100 / 9);
  const carbs = Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4));
  return { protein, carbs, fat }; // 2000 kcal at 30/40/30 -> 150/199/67
}

export const kcalFromGrams = (g: Macros) => g.protein * 4 + g.carbs * 4 + g.fat * 9;

export function percentFromGrams(g: Macros): Macros {
  const k = kcalFromGrams(g) || 1;
  return { protein: r((g.protein * 400) / k, 1), carbs: r((g.carbs * 400) / k, 1), fat: r((g.fat * 900) / k, 1) };
}

/* ---------- Food lines ---------- */

function toGrams(amount: number, unit: string, food: Food): number | null {
  if (MASS_TO_G[unit]) return amount * MASS_TO_G[unit];
  if (unit === food.serving.unit && food.serving.grams) return (amount / food.serving.amount) * food.serving.grams;
  const eq = food.equivalents.find((e) => e.unit === unit && e.grams);
  return eq ? (amount / eq.qty) * eq.grams! : null;
}

/** The grams a line weighs, or null when its unit cannot be turned into grams for this food. */
export function lineGrams(line: Pick<FoodLine, 'amount' | 'unit'>, food: Food): number | null {
  return toGrams(line.amount, line.unit, food);
}

/** Multiplier applied to food.nutrition, which is per food.serving. */
export function lineFactor(line: Pick<FoodLine, 'amount' | 'unit'>, food: Food): number {
  if (line.unit === food.serving.unit) return line.amount / food.serving.amount;
  const g = toGrams(line.amount, line.unit, food);
  const base = toGrams(food.serving.amount, food.serving.unit, food);
  return g != null && base ? g / base : 0;
}

/** The line's nutrition, with any cell the coach overrode put in place of the calculated value. */
export function lineNutrition(line: FoodLine, food: Food): Nutrition {
  const f = lineFactor(line, food);
  const n = food.nutrition;
  const micros: Nutrition['micros'] = {};
  for (const [k, v] of Object.entries(n.micros)) micros[k as NutrientKey] = (v as number) * f;
  const out: Nutrition = { kcal: n.kcal * f, protein: n.protein * f, carbs: n.carbs * f, fat: n.fat * f, micros };
  for (const [k, v] of Object.entries(line.overrides ?? {})) {
    if (k === 'kcal' || k === 'protein' || k === 'carbs' || k === 'fat') out[k] = v as number;
    else out.micros[k as NutrientKey] = v as number;
  }
  return out;
}

/** Sum lines. A micro is `undefined` (shown as "-") if any food lacks it. */
export function sumNutrition(items: Nutrition[], microKeys: NutrientKey[] = ALL_NUTRIENT_KEYS) {
  const total = { kcal: 0, protein: 0, carbs: 0, fat: 0, micros: {} as Partial<Record<NutrientKey, number | undefined>> };
  for (const n of items) {
    total.kcal += n.kcal;
    total.protein += n.protein;
    total.carbs += n.carbs;
    total.fat += n.fat;
  }
  for (const k of microKeys) {
    total.micros[k] =
      items.length && items.every((n) => n.micros[k] != null) ? items.reduce((s, n) => s + (n.micros[k] as number), 0) : undefined;
  }
  return total;
}

/* ---------- Meal distribution ---------- */

export function mealDistribution(mealKcals: { id: string; name: string; kcal: number }[]) {
  const total = mealKcals.reduce((s, m) => s + m.kcal, 0);
  return { total, meals: mealKcals.map((m) => ({ ...m, pct: total ? Math.round((m.kcal / total) * 100) : 0 })) };
}

/* ---------- Auto Balance ---------- */

/** Returns new amounts for the unlocked lines. perUnit is the macros of one unit of the line's current unit. */
export function autoBalance(
  lines: { id: string; amount: number; unit: string; perUnit: Macros }[],
  lockedId: string,
  target: Macros,
  o = { min: 0.25, max: 3, lambda: 0.02, iters: 400 },
): Record<string, number> {
  const keys: Macro[] = ['protein', 'carbs', 'fat'];
  const fixed: Macros = { protein: 0, carbs: 0, fat: 0 };
  const free = lines.filter((l) => {
    const isFree = l.id !== lockedId && l.amount > 0;
    if (!isFree) keys.forEach((k) => (fixed[k] += l.amount * l.perUnit[k]));
    return isFree;
  });
  if (!free.length) return {};
  const A = free.map((l) => keys.map((k) => (target[k] > 0 ? (l.amount * l.perUnit[k]) / target[k] : 0)));
  const b = keys.map((k) => (target[k] > 0 ? (target[k] - fixed[k]) / target[k] : 0));
  const lr = 1 / (2 * (A.flat().reduce((s, v) => s + v * v, 0) + o.lambda));
  let m = free.map(() => 1);
  for (let it = 0; it < o.iters; it++) {
    const res = keys.map((_, k) => A.reduce((s, row, i) => s + m[i] * row[k], 0) - b[k]);
    m = m.map((mi, i) => {
      const grad = 2 * keys.reduce((s, _, k) => s + res[k] * A[i][k], 0) + 2 * o.lambda * (mi - 1);
      return Math.min(o.max, Math.max(o.min, mi - lr * grad));
    });
  }
  const step = (u: string) => (u === 'g' ? 5 : 0.25);
  return Object.fromEntries(
    free.map((l, i) => [l.id, Math.max(step(l.unit), Math.round((l.amount * m[i]) / step(l.unit)) * step(l.unit))]),
  );
}

/* ---------- Similar-macro swaps ---------- */

type MacroSnap = { kcal: number } & Macros;
const dominant = (n: Macros) =>
  (['protein', 'carbs', 'fat'] as Macro[]).reduce(
    (a, k) => (n[k] * KCAL_PER_G[k] > n[a] * KCAL_PER_G[a] ? k : a),
    'protein' as Macro,
  );

export function similarMacroSwaps(
  orig: { foodId: string } & MacroSnap,
  foods: Food[],
  o = { limit: 10, minScore: 85, roundToG: 1 },
) {
  if (orig.kcal <= 0) return [];
  const dom = dominant(orig);
  return foods
    .map((f) => {
      const baseG = toGrams(f.serving.amount, f.serving.unit, f);
      if (f.id === orig.foodId || !baseG || f.nutrition.kcal <= 0) return null;
      const kcalPerG = f.nutrition.kcal / baseG;
      const grams = Math.max(o.roundToG, Math.round(orig.kcal / kcalPerG / o.roundToG) * o.roundToG);
      const k = grams / baseG;
      const n = {
        kcal: f.nutrition.kcal * k,
        protein: f.nutrition.protein * k,
        carbs: f.nutrition.carbs * k,
        fat: f.nutrition.fat * k,
      };
      const err = 4 * Math.abs(n.protein - orig.protein) + 4 * Math.abs(n.carbs - orig.carbs) + 9 * Math.abs(n.fat - orig.fat);
      const score = Math.max(0, Math.round(100 * (1 - err / (2 * orig.kcal))));
      return { food: f, grams, ...n, score };
    })
    .filter((s): s is NonNullable<typeof s> => !!s && s.score >= o.minScore && dominant(s) === dom)
    .sort((a, b) => b.score - a.score)
    .slice(0, o.limit);
}
// Swap modal: roundToG = 1. Client swap options: roundToG = 5.

/* ---------- Alternate menus ---------- */

export function cloneMenu(main: Meal[], newId: () => string): Meal[] {
  return main.map((m) => ({
    ...structuredClone(m),
    id: newId(),
    mainMealId: m.id,
    foods: m.foods.map((f) => ({ ...structuredClone(f), id: newId() })),
  }));
}

export function isMenuChanged(main: Meal[], alt: Meal[]): boolean {
  const sig = (meals: Meal[]) =>
    JSON.stringify(meals.map((m) => [m.name, m.foods.filter((f) => f.foodId).map((f) => [f.foodId, f.amount, f.unit])]));
  return sig(main) !== sig(alt);
}

/* ---------- Macro-only meal targets ---------- */

export function evenShares(n: number): number[] {
  const base = Math.floor((100 / n) * 100) / 100;
  const shares = Array(n).fill(base);
  shares[0] = r(100 - base * (n - 1)); // 3 meals -> 33.34 / 33.33 / 33.33
  return shares;
}

export function allocateMealTargets(daily: { kcal: number } & Macros, meals: TargetMeal[]) {
  // 1) Calories: grams-mode meals and fixed shares stay; auto-fill meals split what is left equally.
  const kcalOf = (t: MealTarget) => (t.mode === 'grams' ? kcalFromGrams(t.grams!) : (daily.kcal * t.sharePct) / 100);
  const fixedMeals = meals.filter((m) => m.target.mode === 'grams' || !m.target.autoFill);
  const autoMeals = meals.filter((m) => !fixedMeals.includes(m));
  const fixedPct = fixedMeals.reduce((s, m) => s + (kcalOf(m.target) / daily.kcal) * 100, 0);
  const remaining = Math.max(0, 100 - fixedPct);
  const autoShares = autoMeals.length ? evenShares(autoMeals.length).map((p) => r((p * remaining) / 100)) : [];
  const share = new Map<string, number>();
  fixedMeals.forEach((m) => share.set(m.id, r((kcalOf(m.target) / daily.kcal) * 100)));
  autoMeals.forEach((m, i) => share.set(m.id, autoShares[i]));

  // 2) Macros: grams meals and fixed splits keep theirs; balanced meals share the leftover grams by kcal weight.
  const out = meals.map((m) => ({
    id: m.id,
    name: m.name,
    sharePct: share.get(m.id)!,
    kcal: r((daily.kcal * share.get(m.id)!) / 100),
    g: null as Macros | null,
  }));
  const left: Macros = { protein: daily.protein, carbs: daily.carbs, fat: daily.fat };
  out.forEach((o, i) => {
    const t = meals[i].target;
    if (t.mode === 'grams') o.g = { ...t.grams! };
    else if (!t.balanceMacros)
      o.g = { protein: (o.kcal * t.splitPct.protein) / 400, carbs: (o.kcal * t.splitPct.carbs) / 400, fat: (o.kcal * t.splitPct.fat) / 900 };
    if (o.g) (['protein', 'carbs', 'fat'] as Macro[]).forEach((k) => (left[k] -= o.g![k]));
  });
  const balanced = out.filter((o) => !o.g);
  const balancedKcal = balanced.reduce((s, o) => s + o.kcal, 0) || 1;
  balanced.forEach((o) => {
    const w = o.kcal / balancedKcal;
    o.g = { protein: Math.max(0, left.protein * w), carbs: Math.max(0, left.carbs * w), fat: Math.max(0, left.fat * w) };
  });

  const rows = out.map((o) => ({
    ...o,
    g: { protein: r(o.g!.protein), carbs: r(o.g!.carbs), fat: r(o.g!.fat) },
    splitPct: percentFromGrams(o.g!), // what shows in "Macro split within {Meal}"
  }));
  const planned = rows.reduce(
    (s, o) => ({ kcal: s.kcal + o.kcal, protein: s.protein + o.g.protein, carbs: s.carbs + o.g.carbs, fat: s.fat + o.g.fat }),
    { kcal: 0, protein: 0, carbs: 0, fat: 0 },
  );
  const pctOf = (value: number, target: number) => (target > 0 ? r((value / target) * 100) : 100);
  const allocatedPct = {
    kcal: pctOf(planned.kcal, daily.kcal),
    protein: pctOf(planned.protein, daily.protein),
    carbs: pctOf(planned.carbs, daily.carbs),
    fat: pctOf(planned.fat, daily.fat),
  };
  const matches = Object.values(allocatedPct).every((p) => Math.abs(p - 100) <= 0.5);
  return { rows, planned, daily, allocatedPct, matches, diffKcal: r(planned.kcal - daily.kcal) };
}

/** Editing one macro % in a meal: rebalance the other two proportionally so the total stays 100. */
export function rebalanceSplit(split: Macros, edited: Macro, value: number): Macros {
  const others = (['protein', 'carbs', 'fat'] as Macro[]).filter((k) => k !== edited);
  const rest = Math.max(0, 100 - value);
  const curr = others.reduce((s, k) => s + split[k], 0);
  const next = { ...split, [edited]: value } as Macros;
  others.forEach((k) => (next[k] = curr ? r((split[k] / curr) * rest) : r(rest / 2)));
  next[others[1]] = r(100 - value - next[others[0]]); // absorb rounding
  return next;
}
