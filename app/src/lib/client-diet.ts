import { addDays } from './dates';
import { calorieStatus, ringPercent, type CalorieStatus } from './diet';
import { itemMacros, quantityMacros, sumMacros, type Macros } from './food-diary';
import { planItemAmount } from './nutrition';
import { chooseCurrentTarget, latestNutritionTarget, type CurrentTargetSource, type NutritionTargetRow } from './nutrition-targets';
import type { createClient } from './supabase/server';

type ClientSupabase = Awaited<ReturnType<typeof createClient>>;

export type DietPlanRow = {
  id: string;
  kcal_target: number;
  protein_target_g: number;
  carbs_target_g: number;
  fat_target_g: number;
  assigned_at: string;
};

type MealRow = {
  id: string;
  name: string;
  position: number;
  // An item is grams, or a count ("Qty") of the food's serving when the food has no gram weight.
  meal_items: {
    grams: number | null;
    quantity: number | null;
    position: number;
    foods: ({ name: string; serving_amount: number } & Macros) | null;
  }[];
};

export type DayMeal = {
  id: string;
  name: string;
  items: { name: string; amount: string }[];
  macros: Macros;
  done: boolean;
};

// Everything the client sees about one day's diet: the Diet page and the Today card both use it.
export type DayDiet = {
  current: CurrentTargetSource;
  target: Macros | null;
  latestTarget: NutritionTargetRow | null;
  meals: DayMeal[];
  eaten: Macros;
  doneCount: number;
  status: CalorieStatus;
  kcalPercent: number;
  over: boolean;
  // Meals can only be ticked from two days back to one day ahead, counted from the server's date (UTC).
  editable: boolean;
};

const ZERO: Macros = { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 };

export function planItemMacros(item: MealRow['meal_items'][number]): Macros {
  if (!item.foods) return ZERO;
  if (item.quantity != null) return quantityMacros(Number(item.quantity), Number(item.foods.serving_amount), item.foods);
  return itemMacros(Number(item.grams), item.foods);
}

export async function loadDayDiet(supabase: ClientSupabase, clientId: string, date: string): Promise<DayDiet> {
  const [planResult, targetResult, completionsResult] = await Promise.all([
    supabase
      .from('nutrition_plans')
      .select('id, kcal_target, protein_target_g, carbs_target_g, fat_target_g, assigned_at')
      .is('ended_at', null)
      .maybeSingle(),
    supabase
      .from('nutrition_targets')
      .select('starts_on, kcal, protein_g, carbs_g, fat_g')
      .eq('client_id', clientId)
      .order('starts_on', { ascending: false })
      .limit(1),
    supabase.from('meal_completions').select('meal_id').eq('client_id', clientId).eq('log_date', date),
  ]);
  for (const result of [planResult, targetResult, completionsResult]) {
    if (result.error) throw result.error;
  }

  // The target is the coach's plan when it is the newer one, otherwise the coach's latest target (as on the food diary).
  const plan = planResult.data as DietPlanRow | null;
  const latestTarget = latestNutritionTarget((targetResult.data ?? []) as NutritionTargetRow[]);
  const current = chooseCurrentTarget(plan ? { assigned_at: plan.assigned_at } : null, latestTarget);
  const target: Macros | null =
    current === 'app_plan' && plan
      ? { kcal: plan.kcal_target, protein_g: plan.protein_target_g, carbs_g: plan.carbs_target_g, fat_g: plan.fat_target_g }
      : current === 'coach_history' && latestTarget
        ? { kcal: Number(latestTarget.kcal), protein_g: Number(latestTarget.protein_g), carbs_g: Number(latestTarget.carbs_g), fat_g: Number(latestTarget.fat_g) }
        : null;

  // The meals of the current plan only, in the plan's order. An ended plan's meals are never shown.
  let planMeals: MealRow[] = [];
  if (current === 'app_plan' && plan) {
    const { data, error } = await supabase
      .from('nutrition_meals')
      .select('id, name, position, meal_items(grams, quantity, position, foods(name, kcal, protein_g, carbs_g, fat_g, serving_amount))')
      .eq('plan_id', plan.id)
      // The main menu only: the day's targets and compliance are read against it. Alternate menus are not counted here.
      .eq('menu_position', 0)
      .order('position');
    if (error) throw error;
    planMeals = (data ?? []) as unknown as MealRow[];
  }
  const done = new Set(((completionsResult.data ?? []) as { meal_id: string }[]).map((row) => row.meal_id));
  const meals: DayMeal[] = planMeals.map((meal) => {
    const items = [...meal.meal_items].sort((a, b) => a.position - b.position);
    const macros = sumMacros(items.map(planItemMacros));
    return {
      id: meal.id,
      name: meal.name,
      items: items.map((item) => ({ name: item.foods?.name ?? 'Food', amount: planItemAmount(item) })),
      macros,
      done: done.has(meal.id),
    };
  });

  const eaten = sumMacros(meals.filter((meal) => meal.done).map((meal) => meal.macros));
  const status = calorieStatus(eaten.kcal, target?.kcal ?? null);
  const serverToday = new Date().toISOString().slice(0, 10);

  return {
    current,
    target,
    latestTarget,
    meals,
    eaten,
    doneCount: meals.filter((meal) => meal.done).length,
    status,
    kcalPercent: ringPercent(eaten.kcal, target?.kcal ?? null),
    over: status.kind === 'over',
    editable: date >= addDays(serverToday, -2) && date <= addDays(serverToday, 1),
  };
}
