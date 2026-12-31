// Loads the client's meal plan for one day (client app phase 3): every menu of the current plan with its meals and foods, the
// foods ticked for the day, and the name and instructions of the template the coach copied the plan from.
import { addDays } from './dates';
import type { Macros } from './food-diary';
import { planFood, tickedFoods, type PlanItemRow, type PlanMeal } from './meal-plan-day';
import { chooseCurrentTarget, latestNutritionTarget, type CurrentTargetSource, type NutritionTargetRow } from './nutrition-targets';
import type { createClient } from './supabase/server';

type ClientSupabase = Awaited<ReturnType<typeof createClient>>;

// One menu of the plan. Position 0 is the main menu, whose targets are the plan's own; alternate menus follow in order.
export type PlanMenu = { position: number; name: string; target: Macros | null; meals: PlanMeal[] };

export type MealPlanDay = {
  // The coach's plan in the app, the coach's latest target only, or nothing yet.
  current: CurrentTargetSource;
  target: Macros | null;
  latestTarget: NutritionTargetRow | null;
  planName: string | null;
  instructions: string | null;
  updatedOn: string | null;
  // The main menu's meals. The Daily Log reads the main menu.
  meals: PlanMeal[];
  // Every menu of the plan, the main menu first. Empty unless the coach's plan is the current one.
  menus: PlanMenu[];
  ticked: string[];
  // Foods can only be ticked from two days back to one day ahead, counted from the server's date (UTC).
  editable: boolean;
};

type PlanRow = {
  id: string;
  kcal_target: number;
  protein_target_g: number;
  carbs_target_g: number;
  fat_target_g: number;
  assigned_at: string;
  menu_name: string | null;
};
type MealRow = { id: string; name: string; position: number; menu_position: number; meal_items: PlanItemRow[] };
type AlternateMenuRow = { position: number; name: string; kcal_target: number; protein_target_g: number; carbs_target_g: number; fat_target_g: number };

const FOOD_COLUMNS = 'name, brand, kcal, protein_g, carbs_g, fat_g, fiber_g, serving_amount, serving_unit, micros';

// The meals of one menu, in the menu's order. The rows arrive ordered by menu, then by position.
function mealsOfMenu(rows: MealRow[], menuPosition: number): PlanMeal[] {
  return rows
    .filter((meal) => meal.menu_position === menuPosition)
    .map((meal) => ({
      id: meal.id,
      name: meal.name,
      foods: [...meal.meal_items].sort((a, b) => a.position - b.position).map(planFood),
    }));
}

export async function loadMealPlanDay(supabase: ClientSupabase, clientId: string, date: string): Promise<MealPlanDay> {
  const [planResult, targetResult, mealDoneResult, foodDoneResult, templateResult] = await Promise.all([
    supabase
      .from('nutrition_plans')
      .select('id, kcal_target, protein_target_g, carbs_target_g, fat_target_g, assigned_at, menu_name')
      .is('ended_at', null)
      .maybeSingle(),
    supabase.from('nutrition_targets').select('starts_on, kcal, protein_g, carbs_g, fat_g').eq('client_id', clientId).order('starts_on', { ascending: false }).limit(1),
    supabase.from('meal_completions').select('meal_id').eq('client_id', clientId).eq('log_date', date),
    supabase.from('meal_item_completions').select('meal_item_id').eq('client_id', clientId).eq('log_date', date),
    supabase.rpc('my_plan_template'),
  ]);
  for (const result of [planResult, targetResult, mealDoneResult]) {
    if (result.error) throw result.error;
  }
  // Food ticks and the template's instructions are extras: if they fail to load, the plan still shows.
  const foodRows = foodDoneResult.error ? [] : ((foodDoneResult.data ?? []) as { meal_item_id: string }[]);
  const template = templateResult.error ? null : (((templateResult.data ?? []) as { name: string; instructions: string | null }[])[0] ?? null);

  const plan = planResult.data as PlanRow | null;
  const latestTarget = latestNutritionTarget((targetResult.data ?? []) as NutritionTargetRow[]);
  const current = chooseCurrentTarget(plan ? { assigned_at: plan.assigned_at } : null, latestTarget);
  const target: Macros | null =
    current === 'app_plan' && plan
      ? { kcal: plan.kcal_target, protein_g: Number(plan.protein_target_g), carbs_g: Number(plan.carbs_target_g), fat_g: Number(plan.fat_target_g) }
      : current === 'coach_history' && latestTarget
        ? { kcal: Number(latestTarget.kcal), protein_g: Number(latestTarget.protein_g), carbs_g: Number(latestTarget.carbs_g), fat_g: Number(latestTarget.fat_g) }
        : null;

  let menus: PlanMenu[] = [];
  if (current === 'app_plan' && plan) {
    const [mealsResult, alternatesResult] = await Promise.all([
      supabase
        .from('nutrition_meals')
        .select(`id, name, position, menu_position, meal_items(id, grams, quantity, position, foods(${FOOD_COLUMNS}))`)
        .eq('plan_id', plan.id)
        .order('menu_position')
        .order('position'),
      supabase
        .from('nutrition_menus')
        .select('position, name, kcal_target, protein_target_g, carbs_target_g, fat_target_g')
        .eq('plan_id', plan.id)
        .order('position'),
    ]);
    if (mealsResult.error) throw mealsResult.error;
    if (alternatesResult.error) throw alternatesResult.error;
    const rows = (mealsResult.data ?? []) as unknown as MealRow[];
    const alternates = (alternatesResult.data ?? []) as unknown as AlternateMenuRow[];

    menus = [
      { position: 0, name: plan.menu_name ?? 'Main menu', target, meals: mealsOfMenu(rows, 0) },
      ...alternates.map((menu) => ({
        position: menu.position,
        name: menu.name,
        target: {
          kcal: Number(menu.kcal_target),
          protein_g: Number(menu.protein_target_g),
          carbs_g: Number(menu.carbs_target_g),
          fat_g: Number(menu.fat_target_g),
        },
        meals: mealsOfMenu(rows, menu.position),
      })),
    ];
  }

  // Ticks are kept per food and per meal, so the foods ticked on any menu of the day are all read here.
  const ticked = tickedFoods(
    menus.flatMap((menu) => menu.meals),
    foodRows.map((row) => row.meal_item_id),
    ((mealDoneResult.data ?? []) as { meal_id: string }[]).map((row) => row.meal_id),
  );
  const serverToday = new Date().toISOString().slice(0, 10);

  return {
    current,
    target,
    latestTarget,
    planName: current === 'app_plan' ? (template?.name ?? null) : null,
    instructions: current === 'app_plan' ? (template?.instructions ?? null) : null,
    updatedOn: current === 'app_plan' && plan ? plan.assigned_at.slice(0, 10) : null,
    meals: menus[0]?.meals ?? [],
    menus,
    ticked: [...ticked],
    editable: date >= addDays(serverToday, -2) && date <= addDays(serverToday, 1),
  };
}
