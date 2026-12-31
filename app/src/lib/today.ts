import { dayOffset, isCheckinDay, type CheckinDay } from './clients/schedule';
import { addDays } from './dates';

// Helpers for the client's Today page: the greeting, the date line, the check-in due date, and a workout's progress.
// Every date is an ISO day (YYYY-MM-DD) in the client's own time zone, which the page reads from the device.

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

// Morning before 12:00, afternoon from 12:00 to 17:59, evening from 18:00.
export function greetingFor(hour: number): 'Good morning' | 'Good afternoon' | 'Good evening' {
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

// "Thursday, 3 December 2026".
export function dateLabel(iso: string): string {
  const date = new Date(`${iso}T00:00:00Z`);
  return `${WEEKDAYS[date.getUTCDay()]}, ${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

// "Tuesday, 1 December".
export function shortDateLabel(iso: string): string {
  const date = new Date(`${iso}T00:00:00Z`);
  return `${WEEKDAYS[date.getUTCDay()]}, ${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`;
}

export function weekdayName(iso: string): string {
  return WEEKDAYS[new Date(`${iso}T00:00:00Z`).getUTCDay()];
}

// Whole days from one ISO day to another. Negative when `to` is earlier.
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
}

// The day the weekly check-in is due: the coach's check-in day in this week when one is set, otherwise Sunday.
export function checkInDueDate(weekStart: string, checkinDay: string | null): string {
  const offset = isCheckinDay(checkinDay) ? dayOffset(checkinDay as CheckinDay) : 6;
  return addDays(weekStart, offset);
}

// When the next check-in opens: the Monday of the week that is `everyWeeks` weeks on (one week when not set).
export function nextCheckInOpens(weekStart: string, everyWeeks: number | null): string {
  const weeks = everyWeeks !== null && everyWeeks >= 1 && everyWeeks <= 4 ? everyWeeks : 1;
  return addDays(weekStart, weeks * 7);
}

// How far through the check-in week the day is, from 1/7 on Monday to 7/7 on Sunday.
export function weekProgress(weekStart: string, today: string): number {
  return (daysBetween(weekStart, today) + 1) / 7;
}

export type ExerciseSets = { sets: number; rest_seconds: number };

// A rough length for a workout: each set takes about 45 seconds, plus the rest after it. At least one minute.
export function estimateMinutes(exercises: ExerciseSets[]): number {
  const seconds = exercises.reduce((sum, exercise) => sum + exercise.sets * (45 + exercise.rest_seconds), 0);
  return Math.max(1, Math.round(seconds / 60));
}

export type SetLogLike = { set_number: number; done: boolean; updated_at?: string | null };
export type ExerciseLogs = { sets: number; set_logs: SetLogLike[] };

// How much of one workout is done. A set counts once it is marked done. The finish time is the latest save of a set,
// and only when every set is done.
export function workoutProgress(exercises: ExerciseLogs[]): { total: number; done: number; finishedAt: string | null } {
  let total = 0;
  let done = 0;
  let finishedAt: string | null = null;
  for (const exercise of exercises) {
    total += exercise.sets;
    for (const log of exercise.set_logs) {
      if (!log.done || log.set_number < 1 || log.set_number > exercise.sets) continue;
      done += 1;
      if (log.updated_at && (finishedAt === null || log.updated_at > finishedAt)) finishedAt = log.updated_at;
    }
  }
  if (total === 0 || done < total) return { total, done, finishedAt: null };
  return { total, done, finishedAt };
}
