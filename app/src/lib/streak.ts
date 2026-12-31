import { addDays } from './dates';

// Habit streak, worked out from the logs. Nothing is stored: the app computes it on each view.
// The streak is the run of consecutive logged days that ends today. When today is not logged yet, the run can
// still end yesterday, so an unticked today does not reset it. A gap resets the count. Days after today are ignored.
// Dates are ISO strings (YYYY-MM-DD), as the logs store them.
export function currentStreak(loggedDates: readonly string[], today: string): number {
  const logged = new Set(loggedDates);
  let day = logged.has(today) ? today : addDays(today, -1);
  let streak = 0;
  while (logged.has(day)) {
    streak += 1;
    day = addDays(day, -1);
  }
  return streak;
}

// How far back the page reads the logs to count a streak. A daily habit gives at most this many rows per habit,
// which stays under the API's default row limit.
export const STREAK_LOOKBACK_DAYS = 400;

// The words shown to the client for a streak of n days.
export function streakLabel(days: number): string {
  if (days <= 0) return 'No streak yet';
  if (days === 1) return '1 day in a row';
  return `${days} days in a row`;
}
