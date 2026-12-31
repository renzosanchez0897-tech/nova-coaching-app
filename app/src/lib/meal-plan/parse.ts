// Checks a saved document's shape before it is stored. The browser is not trusted: every number is finite and in range, every
// nutrient key is one we know, and every list has a limit. Errors name the first problem found.
import { ALL_NUTRIENT_KEYS, isNutrientKey, type NutrientKey } from './nutrients';
import { MAX_ALTERNATE_MENUS, CLIENT_SWAP_LIMIT, DEFAULT_MAIN_MENU_NAME, MAX_LINES_PER_MEAL, MAX_MEALS, MAX_MENU_NAME } from './doc';
import type { AlternateMenu, DailyTargets, FoodLine, Macros, Meal, MealPlanDocument, MealTarget, TargetMeal } from './types';

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

class ShapeError extends Error {}

function text(v: unknown, path: string, max: number, optional = false): string {
  if (v === undefined || v === null) {
    if (optional) return '';
    throw new ShapeError(`${path} is missing`);
  }
  if (typeof v !== 'string') throw new ShapeError(`${path} must be text`);
  if (v.length > max) throw new ShapeError(`${path} is longer than ${max} characters`);
  return v;
}

function number(v: unknown, path: string, min: number, max: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new ShapeError(`${path} must be a number`);
  if (v < min || v > max) throw new ShapeError(`${path} must be between ${min} and ${max}`);
  return v;
}

function flag(v: unknown, path: string): boolean {
  if (typeof v !== 'boolean') throw new ShapeError(`${path} must be true or false`);
  return v;
}

function list(v: unknown, path: string, max: number): unknown[] {
  if (!Array.isArray(v)) throw new ShapeError(`${path} must be a list`);
  if (v.length > max) throw new ShapeError(`${path} has more than ${max} items`);
  return v;
}

function object(v: unknown, path: string): Record<string, unknown> {
  if (!isObject(v)) throw new ShapeError(`${path} must be an object`);
  return v;
}

function macros(v: unknown, path: string, min: number, max: number): Macros {
  const o = object(v, path);
  return { protein: number(o.protein, `${path}.protein`, min, max), carbs: number(o.carbs, `${path}.carbs`, min, max), fat: number(o.fat, `${path}.fat`, min, max) };
}

function targets(v: unknown): DailyTargets {
  const o = object(v, 'targets');
  if (o.mode !== 'percent' && o.mode !== 'grams') throw new ShapeError('targets.mode must be percent or grams');
  const p = object(o.percent, 'targets.percent');
  return {
    mode: o.mode,
    percent: { kcal: number(p.kcal, 'targets.percent.kcal', 0, 20000), ...macros(p, 'targets.percent', 0, 100) },
    grams: macros(o.grams, 'targets.grams', 0, 5000),
  };
}

function microTargets(v: unknown): Partial<Record<NutrientKey, number>> {
  const o = object(v, 'microTargets');
  const out: Partial<Record<NutrientKey, number>> = {};
  for (const [key, value] of Object.entries(o)) {
    if (!isNutrientKey(key)) throw new ShapeError(`microTargets has an unknown nutrient: ${key}`);
    if (value === null) continue;
    out[key] = number(value, `microTargets.${key}`, 0, 1000000);
  }
  return out;
}

function line(v: unknown, path: string): FoodLine {
  const o = object(v, path);
  const overrides = o.overrides === undefined ? undefined : object(o.overrides, `${path}.overrides`);
  const cleanOverrides: FoodLine['overrides'] = {};
  if (overrides) {
    for (const [key, value] of Object.entries(overrides)) {
      if (!(key === 'kcal' || key === 'protein' || key === 'carbs' || key === 'fat' || isNutrientKey(key))) {
        throw new ShapeError(`${path}.overrides has an unknown key: ${key}`);
      }
      (cleanOverrides as Record<string, number>)[key] = number(value, `${path}.overrides.${key}`, 0, 1000000);
    }
  }
  const swaps = list(o.clientSwaps ?? [], `${path}.clientSwaps`, CLIENT_SWAP_LIMIT).map((s, i) => {
    const sw = object(s, `${path}.clientSwaps[${i}]`);
    return {
      foodId: text(sw.foodId, `${path}.clientSwaps[${i}].foodId`, 64),
      amount: number(sw.amount, `${path}.clientSwaps[${i}].amount`, 0, 100000),
      unit: text(sw.unit, `${path}.clientSwaps[${i}].unit`, 30),
    };
  });
  const foodId = o.foodId === null ? null : text(o.foodId, `${path}.foodId`, 64);
  return {
    id: text(o.id, `${path}.id`, 64),
    foodId,
    name: text(o.name, `${path}.name`, 200, true),
    amount: number(o.amount, `${path}.amount`, 0, 100000),
    unit: text(o.unit, `${path}.unit`, 30),
    overrides: overrides ? cleanOverrides : undefined,
    clientSwaps: swaps,
  };
}

function meal(v: unknown, path: string): Meal {
  const o = object(v, path);
  const foods = list(o.foods, `${path}.foods`, MAX_LINES_PER_MEAL).map((l, i) => line(l, `${path}.foods[${i}]`));
  return {
    id: text(o.id, `${path}.id`, 64),
    name: text(o.name, `${path}.name`, 80, true),
    time: text(o.time, `${path}.time`, 40, true) || undefined,
    notes: text(o.notes, `${path}.notes`, 2000, true) || undefined,
    mainMealId: o.mainMealId === undefined ? undefined : text(o.mainMealId, `${path}.mainMealId`, 64),
    foods,
  };
}

function menu(v: unknown, path: string): Meal[] {
  return list(v, path, MAX_MEALS).map((m, i) => meal(m, `${path}[${i}]`));
}

function targetMeal(v: unknown, path: string): TargetMeal {
  const o = object(v, path);
  const t = object(o.target, `${path}.target`);
  if (t.mode !== 'percent' && t.mode !== 'grams') throw new ShapeError(`${path}.target.mode must be percent or grams`);
  const flex = t.flexible === undefined ? undefined : object(t.flexible, `${path}.target.flexible`);
  const target: MealTarget = {
    mode: t.mode,
    sharePct: number(t.sharePct, `${path}.target.sharePct`, 0, 100),
    autoFill: flag(t.autoFill, `${path}.target.autoFill`),
    splitPct: macros(t.splitPct, `${path}.target.splitPct`, 0, 100),
    balanceMacros: flag(t.balanceMacros, `${path}.target.balanceMacros`),
    grams: t.grams === undefined ? undefined : macros(t.grams, `${path}.target.grams`, 0, 5000),
    flexible: flex ? { minPct: number(flex.minPct, `${path}.target.flexible.minPct`, 0, 100), maxPct: number(flex.maxPct, `${path}.target.flexible.maxPct`, 0, 100) } : undefined,
  };
  return { id: text(o.id, `${path}.id`, 64), name: text(o.name, `${path}.name`, 80, true), time: text(o.time, `${path}.time`, 40, true) || undefined, target, notes: text(o.notes, `${path}.notes`, 2000, true) || undefined };
}

/** Checks and copies a document from the browser. Returns the first problem found, or the cleaned document. */
export function parseDocument(value: unknown): Result<MealPlanDocument> {
  try {
    const o = object(value, 'document');
    const alternates = list(o.alternateMenus ?? [], 'alternateMenus', MAX_ALTERNATE_MENUS).map((a, i): AlternateMenu => {
      const ao = object(a, `alternateMenus[${i}]`);
      return { id: text(ao.id, `alternateMenus[${i}].id`, 64), name: text(ao.name, `alternateMenus[${i}].name`, MAX_MENU_NAME), meals: menu(ao.meals, `alternateMenus[${i}].meals`) };
    });
    const target = o.targetMeals === null || o.targetMeals === undefined ? null : list(o.targetMeals, 'targetMeals', MAX_MEALS).map((m, i) => targetMeal(m, `targetMeals[${i}]`));
    const visible = list(o.visibleNutrientColumns ?? [], 'visibleNutrientColumns', ALL_NUTRIENT_KEYS.length).map((k) => {
      if (typeof k !== 'string' || !isNutrientKey(k)) throw new ShapeError('visibleNutrientColumns has an unknown nutrient');
      return k;
    });
    return {
      ok: true,
      value: {
        description: text(o.description, 'description', 20000, true),
        instructions: text(o.instructions, 'instructions', 20000, true),
        targets: targets(o.targets),
        microTargets: microTargets(o.microTargets ?? {}),
        visibleNutrientColumns: visible,
        autoBalance: flag(o.autoBalance ?? false, 'autoBalance'),
        // Templates saved before menus could be renamed have no name for the first menu.
        mainMenuName: text(o.mainMenuName ?? DEFAULT_MAIN_MENU_NAME, 'mainMenuName', MAX_MENU_NAME),
        mainMenu: menu(o.mainMenu, 'mainMenu'),
        alternateMenus: alternates,
        targetMeals: target,
      },
    };
  } catch (error) {
    if (error instanceof ShapeError) return { ok: false, error: error.message };
    throw error;
  }
}

export function foodIdsIn(doc: MealPlanDocument): string[] {
  const ids = new Set<string>();
  const menus = [doc.mainMenu, ...doc.alternateMenus.map((a) => a.meals)];
  for (const m of menus) {
    for (const meal of m) {
      for (const l of meal.foods) {
        if (l.foodId) ids.add(l.foodId);
        for (const s of l.clientSwaps) ids.add(s.foodId);
      }
    }
  }
  return [...ids];
}
