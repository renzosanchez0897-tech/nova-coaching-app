// The diet totals panel: how a set of foods' calories split across protein, carbs and fat. Pure, so it is tested
// on its own and the panel only draws it.

export type MacroKey = 'protein' | 'carbs' | 'fat';
export type MacroTotals = { kcal: number; protein: number; carbs: number; fat: number };
export type MacroShare = { key: MacroKey; grams: number; kcal: number; pct: number; from: number; to: number };

export const MACRO_KEYS: MacroKey[] = ['protein', 'carbs', 'fat'];
export const KCAL_PER_GRAM: Record<MacroKey, number> = { protein: 4, carbs: 4, fat: 9 };

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Whole percents that add up to 100 (largest remainder), or all zero when there is nothing to share. */
export function wholePercents(values: number[]): number[] {
  const sum = values.reduce((s, v) => s + v, 0);
  if (sum <= 0) return values.map(() => 0);
  const exact = values.map((v) => (v / sum) * 100);
  const out = exact.map(Math.floor);
  const order = exact.map((v, i) => ({ i, rest: v - Math.floor(v) })).sort((a, b) => b.rest - a.rest);
  // Counted once: the loop must not re-measure the gap while it fills it, or it stops a point short.
  const missing = 100 - out.reduce((s, v) => s + v, 0);
  for (let k = 0; k < missing; k += 1) out[order[k % order.length].i] += 1;
  return out;
}

/**
 * Each macro's grams, its calories (4, 4 and 9 per gram) and its share of those calories. `from` and `to` place the
 * macro on a circle as fractions from 0 to 1, in the order protein, carbs, fat.
 */
export function macroSplit(totals: MacroTotals): MacroShare[] {
  const grams = MACRO_KEYS.map((key) => Math.max(0, totals[key] || 0));
  const kcal = grams.map((g, i) => g * KCAL_PER_GRAM[MACRO_KEYS[i]]);
  const sum = kcal.reduce((s, v) => s + v, 0);
  const pcts = wholePercents(kcal);
  let start = 0;
  return MACRO_KEYS.map((key, i) => {
    const size = sum > 0 ? kcal[i] / sum : 0;
    const share = { key, grams: round1(grams[i]), kcal: Math.round(kcal[i]), pct: pcts[i], from: start, to: start + size };
    start += size;
    return share;
  });
}

/** A meal's share of the day's calories, in whole percent. */
export function shareOfDay(mealKcal: number, dayKcal: number): number {
  return dayKcal > 0 ? Math.round((mealKcal / dayKcal) * 100) : 0;
}
