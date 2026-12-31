// The Diet page: how far the day's eaten calories are from the target, and how many of the day's meals are complete.
// A meal counts toward the day only once the client marks it complete.

// The percent of a target that has been reached, for a ring. Capped at 100. A missing or zero target gives 0.
export function ringPercent(value: number, target: number | null): number {
  if (target === null || target <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((value / target) * 100)));
}

export type CalorieStatus = { kind: 'left' | 'over' | 'reached' | 'none'; amount: number };

// What is left of the calorie target, or how far over it the day is. Whole kcal.
export function calorieStatus(eaten: number, target: number | null): CalorieStatus {
  if (target === null || target <= 0) return { kind: 'none', amount: 0 };
  const difference = Math.round(target - eaten);
  if (difference > 0) return { kind: 'left', amount: difference };
  if (difference < 0) return { kind: 'over', amount: -difference };
  return { kind: 'reached', amount: 0 };
}

export function mealsProgress(done: number, total: number): string {
  if (total === 0) return 'No meals in the plan yet';
  return `${done} of ${total} ${total === 1 ? 'meal' : 'meals'} complete`;
}
