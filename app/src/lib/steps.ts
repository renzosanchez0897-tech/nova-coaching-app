import { addDays, weekStartOf } from './dates';

// The daily step total. Stored as a whole number. The goal is per client, set by the coach, and 10,000 by default.

export const STEP_GOAL_DEFAULT = 10000;
export const STEPS_MAX = 100000;

// A typed total: whole digits only, from 0 to STEPS_MAX.
export function validateSteps(raw: string): { ok: true; value: number } | { ok: false; error: string } {
  const text = raw.trim();
  if (!/^\d+$/.test(text) || Number(text) > STEPS_MAX) {
    return { ok: false, error: 'Enter a whole number from 0 to 100,000.' };
  }
  return { ok: true, value: Number(text) };
}

export function formatSteps(value: number, locale = 'en-US'): string {
  return new Intl.NumberFormat(locale).format(value);
}

// The share of the goal reached, from 0 to 100.
export function goalPercent(steps: number, goal: number): number {
  if (goal <= 0) return 0;
  return Math.min(100, Math.round((steps / goal) * 100));
}

export function stepsLeft(steps: number, goal: number): number {
  return Math.max(0, goal - steps);
}

// The seven days of the week that holds `date`, Monday first.
export function weekDays(date: string): string[] {
  const monday = weekStartOf(date);
  return Array.from({ length: 7 }, (_, index) => addDays(monday, index));
}

// The average of the days that have a total, over the days given. Null when none of them has one.
export function weeklyAverage(byDay: ReadonlyMap<string, number>, days: readonly string[]): number | null {
  const logged = days.map((day) => byDay.get(day)).filter((value): value is number => value !== undefined);
  if (logged.length === 0) return null;
  return Math.round(logged.reduce((sum, value) => sum + value, 0) / logged.length);
}
