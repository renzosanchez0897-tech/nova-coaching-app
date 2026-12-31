// Turns a food row from the database into the builder's Food, and checks a coach's new food before it is saved. Pure, so the
// rules are tested directly (tests/unit/meal-plan-food-data.test.ts).
import { isNutrientKey, type NutrientKey } from './nutrients';
import type { Food } from './types';

export const MY_FOODS = 'My Foods';

export type FoodRow = {
  id: string;
  name: string;
  brand: string | null;
  food_type: string | null;
  flavor: string | null;
  category: string | null;
  owner_account_id: string | null;
  serving_amount: number | string;
  serving_unit: string;
  kcal: number | string;
  protein_g: number | string;
  carbs_g: number | string;
  fat_g: number | string;
  fiber_g: number | string;
  micros: unknown;
  link: string | null;
  notes: string | null;
  food_servings?: { label: string; grams: number | string; is_default: boolean }[] | null;
};

const num = (v: number | string | null | undefined) => (v === null || v === undefined ? 0 : Number(v));

/** Splits a label such as "1 large" into its quantity and unit. A label with no leading number is one of that unit. */
export function parseLabel(label: string): { qty: number; unit: string } {
  const match = /^(\d+(?:\.\d+)?)\s+(.+)$/.exec(label.trim());
  if (match) return { qty: Number(match[1]), unit: match[2] };
  return { qty: 1, unit: label.trim() };
}

export function foodFromRow(row: FoodRow): Food {
  const micros: Partial<Record<NutrientKey, number>> = {};
  if (row.micros && typeof row.micros === 'object' && !Array.isArray(row.micros)) {
    for (const [key, value] of Object.entries(row.micros as Record<string, unknown>)) {
      if (isNutrientKey(key) && typeof value === 'number' && Number.isFinite(value)) micros[key] = value;
    }
  }
  const fiber = num(row.fiber_g);
  micros.fiber = fiber;

  const amount = num(row.serving_amount);
  const equivalents = (row.food_servings ?? []).map((s) => {
    const { qty, unit } = parseLabel(s.label);
    return { qty, unit, grams: num(s.grams) };
  });
  const grams =
    row.serving_unit === 'g'
      ? amount
      : equivalents.find((e) => e.unit === row.serving_unit && e.qty === amount)?.grams;

  return {
    id: row.id,
    name: row.name,
    brand: row.brand ?? undefined,
    foodType: row.food_type ?? undefined,
    flavor: row.flavor ?? undefined,
    category: row.owner_account_id ? MY_FOODS : (row.category ?? 'Other'),
    ownerId: row.owner_account_id ?? undefined,
    serving: { amount, unit: row.serving_unit, grams },
    equivalents,
    nutrition: { kcal: num(row.kcal), protein: num(row.protein_g), carbs: num(row.carbs_g), fat: num(row.fat_g), micros },
    link: row.link ?? undefined,
    notes: row.notes ?? undefined,
  };
}

export const SERVING_UNITS = [
  'g', 'kg', 'mg', 'oz', 'lb', 'mL', 'L', 'fl oz', 'cup', 'tbsp', 'tsp', 'pint', 'quart', 'gallon',
  'serving', 'piece', 'slice', 'scoop', 'egg', 'can', 'bottle', 'packet', 'bar', 'capsule', 'tablet',
];

export type EquivalentInput = { qty: number; unit: string; note: string; grams: number | null };

export type FoodInput = {
  name: string;
  brand: string;
  foodType: string;
  flavor: string;
  servingAmount: number;
  servingUnit: string;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  equivalents: EquivalentInput[];
  link: string;
  notes: string;
};

export type FoodInputResult = { ok: true; value: FoodInput } | { ok: false; error: string };

/** Grams from a note such as "= 30 g" or "=30g". Null when the note does not say. */
export function gramsFromNote(note: string): number | null {
  const match = /=\s*(\d+(?:\.\d+)?)\s*g\b/i.exec(note);
  return match ? Number(match[1]) : null;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function text(v: unknown, label: string, max: number, required = false): string | FoodInputResultError {
  if (v === undefined || v === null) return required ? { error: `${label} is required.` } : '';
  if (typeof v !== 'string') return { error: `${label} must be text.` };
  const trimmed = v.trim();
  if (trimmed === '') return required ? { error: `${label} is required.` } : '';
  if (trimmed.length > max) return { error: `${label} is longer than ${max} characters.` };
  return trimmed;
}

type FoodInputResultError = { error: string };
// A checked value is a string, a number or an error object. Only the error object counts as a failure.
const isError = <T>(v: T | FoodInputResultError): v is FoodInputResultError => typeof v === 'object' && v !== null && 'error' in v;

function amount(v: unknown, label: string, min: number, max: number): number | FoodInputResultError {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isFinite(n)) return { error: `${label} must be a number.` };
  if (n < min || n > max) return { error: `${label} must be between ${min} and ${max}.` };
  return n;
}

/** Checks a food from the add-food form. Only the name is required; the rest makes the macros more accurate. */
export function validateFoodInput(input: unknown): FoodInputResult {
  if (!isObj(input)) return { ok: false, error: 'The food could not be read.' };

  const name = text(input.name, 'Name', 200, true);
  if (isError(name)) return { ok: false, error: name.error };
  const brand = text(input.brand, 'Brand', 80);
  if (isError(brand)) return { ok: false, error: brand.error };
  const foodType = text(input.foodType, 'Food type', 80);
  if (isError(foodType)) return { ok: false, error: foodType.error };
  const flavor = text(input.flavor, 'Flavor or variety', 80);
  if (isError(flavor)) return { ok: false, error: flavor.error };
  const servingUnit = text(input.servingUnit ?? 'g', 'Serving measurement', 30, true);
  if (isError(servingUnit)) return { ok: false, error: servingUnit.error };
  const link = text(input.link, 'Link', 500);
  if (isError(link)) return { ok: false, error: link.error };
  if (link !== '') {
    try {
      const url = new URL(link);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return { ok: false, error: 'The link must start with http:// or https://.' };
    } catch {
      return { ok: false, error: 'The link is not a valid web address.' };
    }
  }
  const notes = text(input.notes, 'Notes', 2000);
  if (isError(notes)) return { ok: false, error: notes.error };

  const servingAmount = amount(input.servingAmount ?? 100, 'Serving size', 0.01, 100000);
  if (isError(servingAmount)) return { ok: false, error: servingAmount.error };
  // An empty macro field counts as zero.
  const macro = (key: string, label: string) => {
    const raw = input[key];
    return amount(raw === '' || raw === undefined || raw === null ? 0 : raw, label, 0, 10000);
  };
  const kcal = macro('kcal', 'Calories');
  if (isError(kcal)) return { ok: false, error: kcal.error };
  const protein = macro('protein', 'Protein');
  if (isError(protein)) return { ok: false, error: protein.error };
  const carbs = macro('carbs', 'Carbs');
  if (isError(carbs)) return { ok: false, error: carbs.error };
  const fat = macro('fat', 'Fat');
  if (isError(fat)) return { ok: false, error: fat.error };
  const fiber = macro('fiber', 'Fiber');
  if (isError(fiber)) return { ok: false, error: fiber.error };

  const rawEquivalents = Array.isArray(input.equivalents) ? input.equivalents : [];
  if (rawEquivalents.length > 20) return { ok: false, error: 'A food can have up to 20 equivalents.' };
  const equivalents: EquivalentInput[] = [];
  for (const raw of rawEquivalents) {
    if (!isObj(raw)) return { ok: false, error: 'An equivalent could not be read.' };
    const qty = amount(raw.qty ?? 1, 'Equivalent quantity', 0.01, 100000);
    if (isError(qty)) return { ok: false, error: qty.error };
    const unit = text(raw.unit, 'Equivalent unit', 30, true);
    if (isError(unit)) return { ok: false, error: unit.error };
    const note = text(raw.note, 'Equivalent note', 80);
    if (isError(note)) return { ok: false, error: note.error };
    const grams = gramsFromNote(note) ?? (typeof raw.grams === 'number' ? raw.grams : null);
    if (grams === null || !(grams > 0)) {
      return { ok: false, error: `Add the grams for "${qty} ${unit}", for example "= 30 g" in the note.` };
    }
    equivalents.push({ qty, unit, note, grams });
  }

  return {
    ok: true,
    value: {
      name,
      brand,
      foodType,
      flavor,
      servingAmount,
      servingUnit,
      kcal,
      protein,
      carbs,
      fat,
      fiber,
      equivalents,
      link,
      notes,
    },
  };
}

/** The stored label for an equivalent: its quantity and unit, such as "1 scoop". */
export function equivalentLabel(e: EquivalentInput): string {
  return `${e.qty} ${e.unit}`;
}
