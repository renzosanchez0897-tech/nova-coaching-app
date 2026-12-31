// Turns a saved meal plan template into the client plan the nutrition tab stores. Pure: the caller loads the template and the
// foods it uses. Clients read foods through the database, so a coach's own foods cannot go into a client's plan yet.
import { MAX_ITEM_GRAMS } from '../nutrition';
import { lineGrams } from './calc';
import { DEFAULT_MAIN_MENU_NAME, menuTotals } from './doc';
import type { Food, Meal, MealPlanTemplate } from './types';

// The same limits the nutrition tab's form uses, and the database function's meal count.
const MIN_KCAL = 500;
const MAX_KCAL = 10000;
const MAX_PROTEIN_G = 1000;
const MAX_CARBS_G = 1500;
const MAX_FAT_G = 600;
export const MAX_CLIENT_PLAN_MEALS = 8;
// A client's plan holds its main menu and up to 7 alternate menus. The database function checks the same count.
export const MAX_CLIENT_PLAN_MENUS = 8;
// The database's limit on a counted item (meal_items.quantity).
export const MAX_ITEM_QUANTITY = 1000;

// An item is grams, or a count ("Qty") of the food's own serving when the food has no gram weight.
export type ClientPlanItem = { food_id: string; grams: number } | { food_id: string; quantity: number };
export type ClientPlanMeal = { name: string; items: ClientPlanItem[] };
// One menu of the plan: its meals and the daily targets its foods add up to.
export type ClientPlanMenu = { name: string; kcal: number; protein: number; carbs: number; fat: number; meals: ClientPlanMeal[] };
// The plan's own targets and meals are its main menu's. Alternate menus follow in the template's order.
export type ClientPlan = {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  meals: ClientPlanMeal[];
  menuName: string;
  alternateMenus: ClientPlanMenu[];
};
export type ClientPlanResult = { ok: true; plan: ClientPlan } | { ok: false; error: string };

type MealsCopy = { ok: true; meals: ClientPlanMeal[] } | { ok: false; error: string };
type MenuCopy = { ok: true; menu: ClientPlanMenu } | { ok: false; error: string };

const fail = (error: string): ClientPlanResult => ({ ok: false, error });
const round1 = (n: number) => Math.round(n * 10) / 10;
const round2 = (n: number) => Math.round(n * 100) / 100;
const menuName = (name: string, fallback: string) => name.trim().slice(0, 80) || fallback;

/** The food ids on every menu of a template, each once. */
export function foodIdsOf(template: MealPlanTemplate): string[] {
  const ids = new Set<string>();
  const menus = [template.document.mainMenu, ...template.document.alternateMenus.map((alternate) => alternate.meals)];
  for (const menu of menus) {
    for (const meal of menu) {
      for (const line of meal.foods) if (line.foodId) ids.add(line.foodId);
    }
  }
  return [...ids];
}

// Copies one menu's meals. A meal with no foods stays out of the client's plan. `subject` and `object` name the menu in
// messages: "The template" and "This template" for the main menu, the menu's name in quotes for an alternate menu.
function copyMeals(menu: Meal[], foods: Map<string, Food>, subject: string, object: string): MealsCopy {
  if (menu.length === 0) return { ok: false, error: `${subject} has no meals to copy.` };
  if (menu.length > MAX_CLIENT_PLAN_MEALS) {
    return { ok: false, error: `A client's plan holds up to ${MAX_CLIENT_PLAN_MEALS} meals. ${object} has ${menu.length}.` };
  }

  const meals: ClientPlanMeal[] = [];
  for (const [index, meal] of menu.entries()) {
    const items: ClientPlanMeal['items'] = [];
    for (const line of meal.foods) {
      if (!line.foodId || line.amount <= 0) continue;
      const food = foods.get(line.foodId);
      if (!food) {
        return { ok: false, error: 'A food in this template is no longer available. Remove it from the template and try again.' };
      }
      const grams = lineGrams(line, food);
      if (grams === null) {
        // No gram weight, e.g. 1 serving of whole egg: the client's plan keeps the count as Qty.
        if (line.unit !== food.serving.unit) {
          return {
            ok: false,
            error: `${food.name} uses ${line.amount} ${line.unit}, which this food can't measure. Change its amount in the template.`,
          };
        }
        const quantity = round2(line.amount);
        if (quantity <= 0) continue;
        if (quantity > MAX_ITEM_QUANTITY) {
          return { ok: false, error: `${food.name} is more than ${MAX_ITEM_QUANTITY} Qty in one line. Split it into smaller amounts.` };
        }
        items.push({ food_id: food.id, quantity });
        continue;
      }
      const rounded = round1(grams);
      if (rounded <= 0) continue;
      if (rounded > MAX_ITEM_GRAMS) {
        return { ok: false, error: `${food.name} is more than ${MAX_ITEM_GRAMS} g in one line. Split it into smaller amounts.` };
      }
      items.push({ food_id: food.id, grams: rounded });
    }
    if (items.length === 0) continue; // the builder's empty default meals stay out of the client's plan
    meals.push({ name: meal.name.trim().slice(0, 80) || `Meal ${index + 1}`, items });
  }
  if (meals.length === 0) return { ok: false, error: `${subject} has no foods to copy. Add foods to a meal first.` };
  return { ok: true, meals };
}

// Copies one menu with the daily targets its foods add up to. The main menu's targets become the plan's targets; each
// alternate menu keeps its own. Every menu must stay in the range a client's plan holds.
function copyMenu(menu: { name: string; meals: Meal[] }, foods: Map<string, Food>, alternate: boolean): MenuCopy {
  const subject = alternate ? `"${menu.name}"` : 'The template';
  const object = alternate ? `"${menu.name}"` : 'This template';
  const copied = copyMeals(menu.meals, foods, subject, object);
  if (!copied.ok) return copied;

  const totals = menuTotals(menu.meals, foods);
  const kcal = Math.round(totals.kcal);
  const protein = round1(totals.protein);
  const carbs = round1(totals.carbs);
  const fat = round1(totals.fat);
  const foodsOf = alternate ? `The foods of "${menu.name}"` : 'The foods';
  if (kcal < MIN_KCAL || kcal > MAX_KCAL) {
    const need = alternate ? 'Each menu' : "A client's plan";
    return { ok: false, error: `${foodsOf} add up to ${kcal} kcal. ${need} needs ${MIN_KCAL} to ${MAX_KCAL} kcal.` };
  }
  if (protein > MAX_PROTEIN_G || carbs > MAX_CARBS_G || fat > MAX_FAT_G) {
    const holds = alternate ? 'a menu' : 'a client plan';
    return { ok: false, error: `${foodsOf} add up to more protein, carbs or fat than ${holds} holds.` };
  }

  return { ok: true, menu: { name: menu.name, kcal, protein, carbs, fat, meals: copied.meals } };
}

/**
 * Copies every menu of the template: the main menu, then the alternate menus in their order. The client's daily targets
 * are what the main menu's foods add up to. The description is not copied. The instructions are not copied either: the
 * plan keeps a link to its template, and the client reads the template's current instructions through my_plan_template().
 * A menu that cannot be copied fails the whole copy and says which menu it is, so no menu is left out without a word.
 */
export function templateToClientPlan(template: MealPlanTemplate, foods: Map<string, Food>): ClientPlanResult {
  if (template.planType === 'macro') {
    return fail('This template sets daily targets only. Add foods to it before copying it to a client.');
  }

  const { document } = template;
  const menuCount = document.alternateMenus.length + 1;
  if (menuCount > MAX_CLIENT_PLAN_MENUS) {
    return fail(`A client's plan holds up to ${MAX_CLIENT_PLAN_MENUS} menus. This template has ${menuCount}.`);
  }

  const main = copyMenu({ name: menuName(document.mainMenuName, DEFAULT_MAIN_MENU_NAME), meals: document.mainMenu }, foods, false);
  if (!main.ok) return fail(main.error);

  const alternateMenus: ClientPlanMenu[] = [];
  for (const [index, alternate] of document.alternateMenus.entries()) {
    const copied = copyMenu({ name: menuName(alternate.name, `Menu ${index + 2}`), meals: alternate.meals }, foods, true);
    if (!copied.ok) return fail(copied.error);
    alternateMenus.push(copied.menu);
  }

  const { kcal, protein, carbs, fat, meals, name } = main.menu;
  return { ok: true, plan: { kcal, protein, carbs, fat, meals, menuName: name, alternateMenus } };
}
