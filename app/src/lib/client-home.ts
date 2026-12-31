import { convertWeight } from './checkin';
import type { DayDiet } from './client-diet';
import { dayOffset, dueAfter, isCheckinDay, type CheckinDay } from './clients/schedule';
import type { WeightUnit } from './constants';
import { addDays, weekStartOf } from './dates';
import { daysBetween } from './today';

// The client Home: the to-dos for today, the week's rings, steps, progress and the coach's stats. Nothing new is stored.
// Each tick still lives in its own table (meal_completions, set_logs, daily_logs, check-ins), and every screen reads those
// same rows, so a meal ticked on the diet page is the same tick here.

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function utc(iso: string): Date {
  return new Date(`${iso}T00:00:00Z`);
}

// "Thursday, December 10".
export function homeDateLabel(iso: string): string {
  const day = utc(iso);
  return `${WEEKDAYS[day.getUTCDay()]}, ${MONTHS[day.getUTCMonth()]} ${day.getUTCDate()}`;
}

// "Dec 16".
export function monthDayLabel(iso: string): string {
  const day = utc(iso);
  return `${SHORT_MONTHS[day.getUTCMonth()]} ${day.getUTCDate()}`;
}

export function weekdayOf(iso: string): string {
  return WEEKDAYS[utc(iso).getUTCDay()];
}

// One letter per weekday, Sunday first, as the dot rows print them.
const INITIALS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

export function weekdayInitial(iso: string): string {
  return INITIALS[utc(iso).getUTCDay()];
}

// The seven days that end on `today`, oldest first.
export function lastSevenDays(today: string): string[] {
  return Array.from({ length: 7 }, (_, index) => addDays(today, index - 6));
}

// The schedule the coach set: a weekday, and a check-in every 1 to 4 weeks. Null when the coach has not set one.
// The coach's optional start date: no check-in is due before it.
export type CheckInSchedule = { day: CheckinDay; everyWeeks: number; startOn?: string | null };

export function checkInSchedule(day: string | null, everyWeeks: number | null, startOn: string | null = null): CheckInSchedule | null {
  if (!isCheckinDay(day) || everyWeeks === null || everyWeeks < 1 || everyWeeks > 4) return null;
  return { day, everyWeeks, startOn };
}

// "Weekly", "Bi-Weekly", "Every 3 Weeks", "Every 4 Weeks".
export function cadenceLabel(everyWeeks: number): string {
  if (everyWeeks === 1) return 'Weekly';
  if (everyWeeks === 2) return 'Bi-Weekly';
  return `Every ${everyWeeks} Weeks`;
}

export type NextCheckIn = {
  dueOn: string;
  // Days from today to the due day. Below zero when it is late.
  daysLeft: number;
  // True when the check-in for the current cycle is open and not sent yet.
  dueNow: boolean;
  // How full the Next Check-In ring is: 0 just after a check-in, 100 on the due day.
  ringPercent: number;
};

// The next check-in. With no check-in yet, one is due on this week's check-in day. After a check-in, the next one is
// due `everyWeeks` weeks on, on the check-in day. A check-in is open from the Monday of the week it is due in.
export function nextCheckIn(schedule: CheckInSchedule, today: string, lastCheckIn: string | null): NextCheckIn {
  const dueOn =
    dueAfter(lastCheckIn, schedule.day, schedule.everyWeeks, schedule.startOn ?? null) ?? addDays(weekStartOf(today), dayOffset(schedule.day));
  const daysLeft = daysBetween(today, dueOn);
  const cycle = schedule.everyWeeks * 7;
  const ringPercent = Math.round(Math.max(0, Math.min(1, 1 - daysLeft / cycle)) * 100);
  return { dueOn, daysLeft, dueNow: weekStartOf(dueOn) <= weekStartOf(today), ringPercent };
}

// Check-ins in a row: each one no more than one cycle after the one before, ending at the latest. The run is broken
// once a whole due week has gone by without a check-in. Counted in weeks, so a bi-weekly run of 3 is 6 weeks.
export function checkInStreakWeeks(checkInDates: readonly string[], everyWeeks: number, today: string): number {
  const weeks = [...new Set(checkInDates.map(weekStartOf))].sort();
  if (weeks.length === 0) return 0;
  const latest = weeks[weeks.length - 1];
  const graceEnds = addDays(latest, everyWeeks * 7 + 7);
  if (weekStartOf(today) >= graceEnds) return 0;
  let first = latest;
  for (let index = weeks.length - 2; index >= 0; index -= 1) {
    if (daysBetween(weeks[index], first) > everyWeeks * 7) break;
    first = weeks[index];
  }
  return daysBetween(first, latest) / 7 + everyWeeks;
}

// The month's check-ins: how many were sent, the due days that fall in the month (from the schedule), whether each due
// week got one, and how many due days are still ahead.
export type MonthCheckIns = { sent: number; due: { date: string; done: boolean }[]; remaining: number; nextDue: string | null };

export function monthCheckIns(input: {
  schedule: CheckInSchedule;
  today: string;
  checkInDates: readonly string[];
  anchorDue: string;
}): MonthCheckIns {
  const { schedule, today, checkInDates, anchorDue } = input;
  const month = today.slice(0, 7);
  const step = schedule.everyWeeks * 7;
  const sentWeeks = new Set(checkInDates.map(weekStartOf));
  // Walk back from the next due day to the start of the month, then forward to its end.
  let first = anchorDue;
  while (first.slice(0, 7) >= month) first = addDays(first, -step);
  const due: { date: string; done: boolean }[] = [];
  for (let day = addDays(first, step); day.slice(0, 7) <= month; day = addDays(day, step)) {
    if (day.slice(0, 7) === month) due.push({ date: day, done: sentWeeks.has(weekStartOf(day)) });
  }
  const ahead = due.filter((slot) => slot.date >= today && !slot.done);
  return {
    sent: checkInDates.filter((date) => date.slice(0, 7) === month).length,
    due,
    remaining: ahead.length,
    nextDue: ahead[0]?.date ?? null,
  };
}

// One thing to do today, from the coach's plan.
export type TodoItem = {
  key: string;
  kind: 'meal' | 'workout' | 'dailyLog' | 'checkin';
  label: string;
  detail: string;
  done: boolean;
  href: string;
};

// The share of this week's to-dos (Monday to today) that are done. Null when nothing was due.
export function consistencyPercent(done: number, total: number): number | null {
  if (total <= 0) return null;
  return Math.round((done / total) * 100);
}

export function weightIn(kg: number | null, unit: WeightUnit): number | null {
  return kg === null ? null : convertWeight(kg, 'kg', unit);
}

type TodoWorkout = { id: string; workout_name: string; done: boolean; sets: { done: number; total: number } };

// Today's to-dos, in the order of the day: the plan's meals, the day's workouts, the daily log, and the check-in when
// one is due this week (it stays on the list, ticked, once it is sent).
export function buildTodos(input: {
  date: string;
  meals: DayDiet['meals'];
  workoutsToday: TodoWorkout[];
  loggedToday: boolean;
  schedule: CheckInSchedule | null;
  next: NextCheckIn | null;
  submittedThisCycle: boolean;
}): TodoItem[] {
  const { date, meals, workoutsToday, loggedToday, schedule, next, submittedThisCycle } = input;
  const todos: TodoItem[] = [
    ...meals.map((meal) => ({
      key: `meal:${meal.id}`,
      kind: 'meal' as const,
      label: meal.name,
      detail: `${Math.round(meal.macros.kcal)} kcal · ${meal.items.length} ${meal.items.length === 1 ? 'food' : 'foods'}`,
      done: meal.done,
      href: `/app/diet?date=${date}`,
    })),
    ...workoutsToday.map((workout) => ({
      key: `workout:${workout.id}`,
      kind: 'workout' as const,
      label: workout.workout_name,
      detail: `${workout.sets.done} of ${workout.sets.total} sets`,
      done: workout.done,
      href: `/app/workouts/${workout.id}/log?date=${date}`,
    })),
    {
      key: 'daily-log',
      kind: 'dailyLog',
      label: "Today's daily log",
      detail: 'Weight, sleep, energy and mood',
      done: loggedToday,
      href: `/app/daily-log?date=${date}`,
    },
  ];
  if (schedule && next && (next.dueNow || submittedThisCycle)) {
    todos.push({
      key: 'checkin',
      kind: 'checkin',
      label: `${cadenceLabel(schedule.everyWeeks)} check-in`,
      detail: submittedThisCycle ? 'Sent this week' : `Due ${weekdayOf(next.dueOn)}`,
      done: submittedThisCycle,
      href: `/app/checkin?date=${date}`,
    });
  }
  return todos;
}
