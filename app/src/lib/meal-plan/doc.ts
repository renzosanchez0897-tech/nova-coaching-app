// The builder's state, as pure functions: each one takes the document or a menu and returns the new one. The React builder
// calls these, and they are tested directly (tests/unit/meal-plan-doc.test.ts). Nothing here touches the database.
import {
  allocateMealTargets,
  autoBalance,
  cloneMenu,
  evenShares,
  gramsFromPercent,
  kcalFromGrams,
  lineNutrition,
  percentFromGrams,
  r,
  sumNutrition,
} from './calc';
import { defaultMicroTargets, type NutrientKey } from './nutrients';
import type {
  AlternateMenu,
  DailyTargets,
  Food,
  FoodLine,
  Macro,
  MealPlanDocument,
  Macros,
  Meal,
  MealTarget,
  TargetMeal,
} from './types';

export function newId(): string {
  return globalThis.crypto.randomUUID();
}

export const DEFAULT_MEALS = ['Breakfast', 'Lunch', 'Dinner', 'Snack'];
export const MAX_PLAN_NAME = 80;
export const MAX_MEALS = 12;
export const MAX_LINES_PER_MEAL = 40;
export const MAX_ALTERNATE_MENUS = 5;
export const DEFAULT_MAIN_MENU_NAME = 'Main menu';
export const MAX_MENU_NAME = 80;
export const CLIENT_SWAP_LIMIT = 5;

export function emptyLine(): FoodLine {
  return { id: newId(), foodId: null, name: '', amount: 0, unit: 'g', clientSwaps: [] };
}

// A new meal has no foods. Foods come in from the Food Database, so there are no blank rows to fill in.
export function newMeal(name: string): Meal {
  return { id: newId(), name, foods: [] };
}

export function emptyTargets(): DailyTargets {
  const percent = { kcal: 2000, protein: 30, carbs: 40, fat: 30 };
  return { mode: 'percent', percent, grams: gramsFromPercent(percent.kcal, percent) };
}

export function emptyDocument(): MealPlanDocument {
  return {
    description: '',
    instructions: '',
    targets: emptyTargets(),
    microTargets: defaultMicroTargets(),
    visibleNutrientColumns: [],
    autoBalance: false,
    mainMenuName: DEFAULT_MAIN_MENU_NAME,
    mainMenu: DEFAULT_MEALS.map(newMeal),
    alternateMenus: [],
    targetMeals: null,
  };
}

/* ---------- Daily targets ---------- */

/** The targets the day is measured against, in the active mode. */
export function activeTargets(t: DailyTargets): { kcal: number } & Macros {
  if (t.mode === 'grams') return { kcal: kcalFromGrams(t.grams), ...t.grams };
  return { kcal: t.percent.kcal, ...gramsFromPercent(t.percent.kcal, t.percent) };
}

/** Switching modes only changes which values show. Both sets are kept, so a round trip changes nothing. */
export function setTargetMode(t: DailyTargets, mode: 'percent' | 'grams'): DailyTargets {
  return { ...t, mode };
}

/** A percent edit recalculates the gram targets. The percentages themselves stay exactly as typed. */
export function setPercentField(t: DailyTargets, field: 'kcal' | Macro, value: number): DailyTargets {
  const percent = { ...t.percent, [field]: value };
  return { ...t, percent, grams: gramsFromPercent(percent.kcal, percent) };
}

/** A gram edit recalculates the calorie goal and percentages from the grams. */
export function setGramsField(t: DailyTargets, field: Macro, value: number): DailyTargets {
  const grams = { ...t.grams, [field]: value };
  return { ...t, grams, percent: { kcal: kcalFromGrams(grams), ...percentFromGrams(grams) } };
}

export function percentSum(t: DailyTargets): number {
  return r(t.percent.protein + t.percent.carbs + t.percent.fat, 2);
}

export function percentTotalsOk(t: DailyTargets): boolean {
  return Math.abs(percentSum(t) - 100) <= 0.5;
}

/* ---------- Menus and lines ---------- */

export function mapMeal(meals: Meal[], mealId: string, fn: (meal: Meal) => Meal): Meal[] {
  return meals.map((m) => (m.id === mealId ? fn(m) : m));
}

export function mapLine(meals: Meal[], lineId: string, fn: (line: FoodLine) => FoodLine): Meal[] {
  return meals.map((m) => ({ ...m, foods: m.foods.map((l) => (l.id === lineId ? fn(l) : l)) }));
}

export function findLine(meals: Meal[], lineId: string): { meal: Meal; line: FoodLine } | null {
  for (const meal of meals) {
    const line = meal.foods.find((l) => l.id === lineId);
    if (line) return { meal, line };
  }
  return null;
}

/** Fills a row with a food at its default serving. Clears overrides, since they belonged to the old food. */
export function fillLine(line: FoodLine, food: Food): FoodLine {
  return {
    ...line,
    foodId: food.id,
    name: food.name,
    amount: food.serving.amount,
    unit: food.serving.unit,
    overrides: undefined,
  };
}

/** Changing the amount clears that row's overrides, as the build script asks. */
export function setLineAmount(line: FoodLine, amount: number): FoodLine {
  return { ...line, amount, overrides: undefined };
}

export function setLineUnit(line: FoodLine, unit: string): FoodLine {
  return { ...line, unit, overrides: undefined };
}

export function setLineOverride(line: FoodLine, key: 'kcal' | Macro | NutrientKey, value: number | null): FoodLine {
  const overrides = { ...(line.overrides ?? {}) } as Record<string, number>;
  if (value === null) delete overrides[key];
  else overrides[key] = value;
  return { ...line, overrides: Object.keys(overrides).length ? (overrides as FoodLine['overrides']) : undefined };
}

export function removeLine(meals: Meal[], lineId: string): Meal[] {
  return meals.map((m) => ({ ...m, foods: m.foods.filter((l) => l.id !== lineId) }));
}

/** Moves a row up or down inside its meal. Keyboard users use the buttons, so this is the one reorder path. */
export function moveLine(meals: Meal[], lineId: string, direction: -1 | 1): Meal[] {
  return meals.map((m) => {
    const index = m.foods.findIndex((l) => l.id === lineId);
    if (index < 0) return m;
    const to = index + direction;
    if (to < 0 || to >= m.foods.length) return m;
    const foods = [...m.foods];
    [foods[index], foods[to]] = [foods[to], foods[index]];
    return { ...m, foods };
  });
}

/** Moves a row to another meal, at its end. */
export function moveLineToMeal(meals: Meal[], lineId: string, targetMealId: string): Meal[] {
  const found = findLine(meals, lineId);
  if (!found || found.meal.id === targetMealId) return meals;
  const target = meals.find((m) => m.id === targetMealId);
  if (!target || target.foods.length >= MAX_LINES_PER_MEAL) return meals;
  return meals.map((m) => {
    if (m.id === found.meal.id) return { ...m, foods: m.foods.filter((l) => l.id !== lineId) };
    if (m.id === targetMealId) return { ...m, foods: [...m.foods, found.line] };
    return m;
  });
}

export function moveMeal(meals: Meal[], mealId: string, direction: -1 | 1): Meal[] {
  const index = meals.findIndex((m) => m.id === mealId);
  const to = index + direction;
  if (index < 0 || to < 0 || to >= meals.length) return meals;
  const next = [...meals];
  [next[index], next[to]] = [next[to], next[index]];
  return next;
}

/** Deleting a meal removes it and its rows. The UI asks first when the meal has foods. */
export function deleteMeal(meals: Meal[], mealId: string): Meal[] {
  return meals.filter((m) => m.id !== mealId);
}

/** Copies a meal with all its foods, right after the original, named "<name> (copy)". Null id when the plan is full. */
export function copyMeal(meals: Meal[], mealId: string): { meals: Meal[]; id: string | null } {
  const index = meals.findIndex((m) => m.id === mealId);
  if (index < 0 || meals.length >= MAX_MEALS) return { meals, id: null };
  const source = meals[index];
  const suffix = ' (copy)';
  const base = (source.name.trim() || 'Meal').slice(0, 80 - suffix.length);
  const copy: Meal = {
    ...structuredClone(source),
    id: newId(),
    name: `${base}${suffix}`,
    // A copy in an alternate menu is a meal of its own, not the stand-in for the original's main meal.
    mainMealId: undefined,
    foods: source.foods.map((line) => ({ ...structuredClone(line), id: newId() })),
  };
  return { meals: [...meals.slice(0, index + 1), copy, ...meals.slice(index + 1)], id: copy.id };
}

export function addMeal(meals: Meal[]): { meals: Meal[]; id: string } {
  const name = `Meal ${meals.length + 1}`;
  const meal = newMeal(name);
  return { meals: meals.length >= MAX_MEALS ? meals : [...meals, meal], id: meal.id };
}

/* ---------- Totals, progress and distribution ---------- */

export function foodsById(foods: Food[]): Map<string, Food> {
  return new Map(foods.map((f) => [f.id, f]));
}

export function lineTotals(line: FoodLine, byId: Map<string, Food>) {
  const food = line.foodId ? byId.get(line.foodId) : undefined;
  return food ? lineNutrition(line, food) : null;
}

export function menuTotals(meals: Meal[], byId: Map<string, Food>, microKeys?: NutrientKey[]) {
  const items = meals.flatMap((m) => m.foods.map((l) => lineTotals(l, byId)).filter((n): n is NonNullable<typeof n> => n !== null));
  return sumNutrition(items, microKeys);
}

export function mealTotals(meal: Meal, byId: Map<string, Food>) {
  const items = meal.foods.map((l) => lineTotals(l, byId)).filter((n): n is NonNullable<typeof n> => n !== null);
  return sumNutrition(items, ['fiber', 'sodium', 'potassium']);
}

/** Each display mode shows the same totals. Calories are the summed food calories in every mode. */
export function progressRows(targets: { kcal: number } & Macros, totals: { kcal: number; protein: number; carbs: number; fat: number }) {
  return {
    calories: { consumed: totals.kcal, target: targets.kcal },
    protein: { consumed: totals.protein, target: targets.protein },
    carbs: { consumed: totals.carbs, target: targets.carbs },
    fat: { consumed: totals.fat, target: targets.fat },
  };
}

export type ProgressMode = 'total' | 'left' | 'percent';

export function formatProgress(mode: ProgressMode, consumed: number, target: number, unit: string): string {
  if (mode === 'total') return `${Math.round(consumed)}${unit} / ${Math.round(target)}${unit}`;
  if (mode === 'left') return `${Math.round(target - consumed)}${unit} left`;
  return `${target > 0 ? Math.round((consumed / target) * 100) : 0}%`;
}

export function barPercent(consumed: number, target: number): number {
  if (target <= 0) return 0;
  return Math.min(100, (consumed / target) * 100);
}

export function distribution(meals: Meal[], byId: Map<string, Food>, targetKcal: number) {
  const perMeal = meals.map((m) => ({ id: m.id, name: m.name, kcal: mealTotals(m, byId).kcal }));
  const programmed = perMeal.reduce((s, m) => s + m.kcal, 0);
  return {
    programmed,
    targetKcal,
    meals: perMeal.map((m) => ({ ...m, share: programmed ? m.kcal / programmed : 0, pct: programmed ? Math.round((m.kcal / programmed) * 100) : 0 })),
  };
}

/* ---------- Auto Balance ---------- */

/**
 * The amount change for one line, and the other lines it moves when Auto Balance is on. Returns the new menu and the lines
 * that changed (so a toast can offer Undo). The edited line keeps the amount the coach typed.
 */
export function applyAmountEdit(
  meals: Meal[],
  lineId: string,
  amount: number,
  byId: Map<string, Food>,
  targets: { kcal: number } & Macros,
  balance: boolean,
): { meals: Meal[]; changed: string[] } {
  const edited = mapLine(meals, lineId, (l) => setLineAmount(l, amount));
  if (!balance) return { meals: edited, changed: [] };

  const lines = edited.flatMap((m) => m.foods).filter((l) => l.foodId && byId.has(l.foodId));
  const withMacros = lines.map((l) => {
    const food = byId.get(l.foodId!)!;
    const perUnit = lineNutrition({ ...l, amount: 1, overrides: undefined }, food);
    return { id: l.id, amount: l.amount, unit: l.unit, perUnit: { protein: perUnit.protein, carbs: perUnit.carbs, fat: perUnit.fat } };
  });
  const next = autoBalance(withMacros, lineId, { protein: targets.protein, carbs: targets.carbs, fat: targets.fat });
  const changed = Object.keys(next).filter((id) => id !== lineId);
  if (!changed.length) return { meals: edited, changed: [] };

  const balanced = edited.map((m) => ({
    ...m,
    foods: m.foods.map((l) => (next[l.id] !== undefined && l.id !== lineId ? { ...l, amount: next[l.id], overrides: undefined } : l)),
  }));
  return { meals: balanced, changed };
}

/* ---------- Alternate menus ---------- */

export function menuById(doc: MealPlanDocument, menuId: string): Meal[] | null {
  if (menuId === 'main') return doc.mainMenu;
  return doc.alternateMenus.find((a) => a.id === menuId)?.meals ?? null;
}

export function withMenu(doc: MealPlanDocument, menuId: string, meals: Meal[]): MealPlanDocument {
  if (menuId === 'main') return { ...doc, mainMenu: meals };
  return { ...doc, alternateMenus: doc.alternateMenus.map((a) => (a.id === menuId ? { ...a, meals } : a)) };
}

/** A new alternate menu starts as a copy of the main menu, with new ids and each copied meal pointing at its main meal. */
export function addAlternateMenu(doc: MealPlanDocument): { doc: MealPlanDocument; id: string } {
  const id = newId();
  const alt: AlternateMenu = { id, name: `Menu ${doc.alternateMenus.length + 1}`, meals: cloneMenu(doc.mainMenu, newId) };
  return { doc: { ...doc, alternateMenus: [...doc.alternateMenus, alt] }, id };
}

export function removeAlternateMenu(doc: MealPlanDocument, menuId: string): MealPlanDocument {
  return { ...doc, alternateMenus: doc.alternateMenus.filter((a) => a.id !== menuId) };
}

/** A menu's name as the coach typed it ('main' is the first menu). Empty while the coach is retyping it. */
export function menuName(doc: MealPlanDocument, menuId: string): string {
  if (menuId === 'main') return doc.mainMenuName;
  return doc.alternateMenus.find((a) => a.id === menuId)?.name ?? '';
}

/** A menu's name for buttons and messages: what the coach typed, or a stand-in while it is empty. */
export function menuLabel(doc: MealPlanDocument, menuId: string): string {
  const name = menuName(doc, menuId).trim();
  if (name) return name;
  if (menuId === 'main') return DEFAULT_MAIN_MENU_NAME;
  const index = doc.alternateMenus.findIndex((a) => a.id === menuId);
  return `Menu ${index + 1}`; // the name a new alternate menu starts with
}

/** Renames a menu, e.g. "Training days" and "Rest days". Longer names are cut to the limit. */
export function renameMenu(doc: MealPlanDocument, menuId: string, name: string): MealPlanDocument {
  const next = name.slice(0, MAX_MENU_NAME);
  if (menuId === 'main') return { ...doc, mainMenuName: next };
  return { ...doc, alternateMenus: doc.alternateMenus.map((a) => (a.id === menuId ? { ...a, name: next } : a)) };
}

/* ---------- Macro-only meal targets ---------- */

export function addTargetMeals(doc: MealPlanDocument): MealPlanDocument {
  const names = ['Breakfast', 'Lunch', 'Dinner'];
  const shares = evenShares(names.length);
  const meals: TargetMeal[] = names.map((name, i) => ({
    id: newId(),
    name,
    target: { mode: 'percent', sharePct: shares[i], autoFill: true, splitPct: { protein: 30, carbs: 40, fat: 30 }, balanceMacros: true },
  }));
  return { ...doc, targetMeals: meals };
}

export function setTargetMealField(meals: TargetMeal[], id: string, change: (t: TargetMeal) => TargetMeal): TargetMeal[] {
  return meals.map((m) => (m.id === id ? change(m) : m));
}

export function setMealTarget(meal: TargetMeal, patch: Partial<MealTarget>): TargetMeal {
  return { ...meal, target: { ...meal.target, ...patch } };
}

export function allocation(doc: MealPlanDocument) {
  if (!doc.targetMeals) return null;
  return allocateMealTargets(activeTargets(doc.targets), doc.targetMeals);
}

/** Adds a food from the database panel to the end of a meal, at its default serving. */
export function appendFood(meals: Meal[], mealId: string, food: Food): Meal[] {
  return mapMeal(meals, mealId, (m) => (m.foods.length >= MAX_LINES_PER_MEAL ? m : { ...m, foods: [...m.foods, fillLine(emptyLine(), food)] }));
}

/** The units a food can be measured in: its serving unit, its equivalents, and grams when the food has a gram weight. */
export function unitOptions(food: Food): string[] {
  const units = new Set<string>([food.serving.unit]);
  for (const e of food.equivalents) units.add(e.unit);
  if (food.serving.unit === 'g' || food.serving.grams !== undefined) units.add('g');
  return [...units];
}

export function addTargetMeal(meals: TargetMeal[]): TargetMeal[] {
  const name = `Meal ${meals.length + 1}`;
  const meal: TargetMeal = {
    id: newId(),
    name,
    target: { mode: 'percent', sharePct: 0, autoFill: true, splitPct: { protein: 30, carbs: 40, fat: 30 }, balanceMacros: true },
  };
  return meals.length >= MAX_MEALS ? meals : [...meals, meal];
}

/* ---------- Save ---------- */

/** Empty rows (no food picked) are dropped on save. */
export function dropEmptyRows(meals: Meal[]): Meal[] {
  return meals.map((m) => ({ ...m, foods: m.foods.filter((l) => l.foodId !== null) }));
}

const COPY_SUFFIX = ' (copy)';

/** The name of a template's copy. A long name is cut so that "(copy)" still fits. */
export function copyName(name: string): string {
  return `${name.slice(0, MAX_PLAN_NAME - COPY_SUFFIX.length).trimEnd()}${COPY_SUFFIX}`;
}

export type Problem = { key: string; message: string };

/** What blocks saving, as a list. An empty list means the template can be saved. */
export function saveProblems(name: string, planType: 'food' | 'macro', doc: MealPlanDocument): Problem[] {
  const problems: Problem[] = [];
  if (name.trim() === '') problems.push({ key: 'name', message: 'Give the plan a name to save it.' });
  // Only a macro-only plan is set by its daily targets; a food-based plan does not show or use them.
  if (planType === 'macro' && doc.targets.mode === 'percent' && !percentTotalsOk(doc.targets)) {
    problems.push({ key: 'percent', message: 'Protein, carbs and fat must add up to 100%.' });
  }
  if (planType === 'food' && [doc.mainMenuName, ...doc.alternateMenus.map((a) => a.name)].some((n) => n.trim() === '')) {
    problems.push({ key: 'menu-name', message: 'Give every menu a name.' });
  }
  const menus: { label: string; meals: Meal[] }[] = [{ label: menuLabel(doc, 'main'), meals: doc.mainMenu }];
  for (const alt of doc.alternateMenus) menus.push({ label: menuLabel(doc, alt.id), meals: alt.meals });
  for (const menu of menus) {
    for (const meal of menu.meals) {
      if (meal.name.trim() === '') problems.push({ key: `meal-${meal.id}`, message: `${menu.label} has a meal with no name.` });
      for (const line of meal.foods) {
        if (line.foodId && !(line.amount > 0)) {
          problems.push({ key: `line-${line.id}`, message: `${line.name || 'A food'} in ${meal.name} needs an amount.` });
        }
      }
    }
  }
  for (const meal of doc.targetMeals ?? []) {
    if (meal.name.trim() === '') problems.push({ key: `target-${meal.id}`, message: 'A meal target has no name.' });
    const flex = meal.target.flexible;
    if (flex && flex.minPct > flex.maxPct) problems.push({ key: `flex-${meal.id}`, message: `${meal.name}: the lowest share is above the highest.` });
  }
  return problems;
}

export function prepareForSave(doc: MealPlanDocument): MealPlanDocument {
  return {
    ...doc,
    mainMenu: dropEmptyRows(doc.mainMenu),
    alternateMenus: doc.alternateMenus.map((a) => ({ ...a, meals: dropEmptyRows(a.meals) })),
  };
}

