// Calorie and macro targets. The coach's history lives in nutrition_targets (one row per start date). The app's own
// plan lives in nutrition_plans. These helpers pick which one is current and describe a target in words.

export type NutritionTargetRow = {
  starts_on: string;
  kcal: number | string;
  protein_g: number | string;
  carbs_g: number | string;
  fat_g: number | string;
};

export type CurrentTargetSource = 'app_plan' | 'coach_history' | 'none';

// The target in force on a date: the latest row that starts on or before it. Null when none has started by then.
export function targetForDate(targets: NutritionTargetRow[], date: string): NutritionTargetRow | null {
  let found: NutritionTargetRow | null = null;
  for (const target of targets) {
    if (target.starts_on <= date && (found === null || target.starts_on > found.starts_on)) found = target;
  }
  return found;
}

// The most recent row by start date, whatever the date is. Null when there are no rows.
export function latestNutritionTarget(targets: NutritionTargetRow[]): NutritionTargetRow | null {
  let found: NutritionTargetRow | null = null;
  for (const target of targets) {
    if (found === null || target.starts_on > found.starts_on) found = target;
  }
  return found;
}

// Which target the client sees as current. The app's plan wins when it exists and was assigned on or after the coach's
// latest target started. A tie goes to the app's plan. The plan's assigned day is the UTC date of assigned_at.
export function chooseCurrentTarget(
  plan: { assigned_at: string } | null,
  target: { starts_on: string } | null,
): CurrentTargetSource {
  if (plan === null) return target === null ? 'none' : 'coach_history';
  if (target === null) return 'app_plan';
  return plan.assigned_at.slice(0, 10) >= target.starts_on ? 'app_plan' : 'coach_history';
}

// The same wording the client sees on the Nutrition page, for any target.
export function targetSummary(target: NutritionTargetRow): string {
  const kcal = Number(target.kcal);
  const protein = Number(target.protein_g);
  const carbs = Number(target.carbs_g);
  const fat = Number(target.fat_g);
  return `${kcal} kcal · protein ${protein} g · carbs ${carbs} g · fat ${fat} g`;
}
