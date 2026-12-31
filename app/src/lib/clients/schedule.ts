import { addDays, weekStartOf } from '@/lib/dates';

// The check-in schedule of one client: a day of the week, every one to four weeks, an optional start date, or no
// check-ins at all. Pure: the caller passes today's date, so the list, the overview and the tools all give the same answer
// for the same day.

export const CHECKIN_DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type CheckinDay = (typeof CHECKIN_DAYS)[number];

export type CheckInState = 'off' | 'not_scheduled' | 'no_check_in' | 'on_time' | 'due' | 'overdue';

export type CheckInStatus = {
  state: CheckInState;
  // The day the next check-in is due, or null when there is no schedule or no check-in yet.
  dueOn: string | null;
  lastCheckIn: string | null;
};

export function isCheckinDay(value: string | null): value is CheckinDay {
  return value !== null && (CHECKIN_DAYS as readonly string[]).includes(value);
}

// Monday is 0, Sunday is 6.
export function dayOffset(day: CheckinDay): number {
  return CHECKIN_DAYS.indexOf(day);
}

// The next check-in: the chosen day, in the week that is `everyWeeks` weeks after the week of the last check-in.
export function nextDueOn(lastCheckIn: string, day: CheckinDay, everyWeeks: number): string {
  return addDays(weekStartOf(lastCheckIn), everyWeeks * 7 + dayOffset(day));
}

// The first check-in on or after the coach's start date: that week's check-in day, or the next week's when the day has
// already gone by.
export function firstDueOn(startOn: string, day: CheckinDay): string {
  const sameWeek = addDays(weekStartOf(startOn), dayOffset(day));
  return sameWeek >= startOn ? sameWeek : addDays(sameWeek, 7);
}

// When the next check-in is due. With a start date and no check-in since it, the first one after the start date. After
// a check-in, `everyWeeks` weeks on. Null when there is no start date and no check-in yet.
export function dueAfter(lastCheckIn: string | null, day: CheckinDay, everyWeeks: number, startOn: string | null): string | null {
  if (startOn !== null && (lastCheckIn === null || lastCheckIn < startOn)) return firstDueOn(startOn, day);
  if (lastCheckIn === null) return null;
  return nextDueOn(lastCheckIn, day, everyWeeks);
}

// The latest of a list of check-in dates, or null when there are none.
export function latestDate(dates: readonly string[]): string | null {
  let latest: string | null = null;
  for (const date of dates) if (latest === null || date > latest) latest = date;
  return latest;
}

export function checkInStatus(input: {
  day: string | null;
  everyWeeks: number | null;
  lastCheckIn: string | null;
  today: string;
  // False when the coach chose "No check-ins". Defaults to true.
  enabled?: boolean;
  startOn?: string | null;
}): CheckInStatus {
  const { day, everyWeeks, lastCheckIn, today } = input;
  if (input.enabled === false) return { state: 'off', dueOn: null, lastCheckIn };
  if (!isCheckinDay(day) || everyWeeks === null || everyWeeks < 1 || everyWeeks > 4) {
    return { state: 'not_scheduled', dueOn: null, lastCheckIn };
  }
  const dueOn = dueAfter(lastCheckIn, day, everyWeeks, input.startOn ?? null);
  if (dueOn === null) return { state: 'no_check_in', dueOn: null, lastCheckIn: null };
  if (today > dueOn) return { state: 'overdue', dueOn, lastCheckIn };
  if (today === dueOn) return { state: 'due', dueOn, lastCheckIn };
  return { state: 'on_time', dueOn, lastCheckIn };
}

// How many check-ins the schedule asks for in a window of weeks, and how many the client sent in that window.
// Null when there is no schedule. The window ends on today's week and is counted back from it.
export function checkInRate(input: {
  everyWeeks: number | null;
  checkInDates: readonly string[];
  today: string;
  windowWeeks?: number;
}): { submitted: number; expected: number } | null {
  const { everyWeeks, checkInDates, today } = input;
  const windowWeeks = input.windowWeeks ?? 12;
  if (everyWeeks === null || everyWeeks < 1 || everyWeeks > 4) return null;
  const windowStart = addDays(weekStartOf(today), -(windowWeeks - 1) * 7);
  const submittedWeeks = new Set(
    checkInDates.filter((date) => date >= windowStart && date <= today).map((date) => weekStartOf(date)),
  );
  return { submitted: submittedWeeks.size, expected: Math.max(1, Math.floor(windowWeeks / everyWeeks)) };
}

// The label a coach reads for a status. Kept here so the list and the profile use the same words.
export const CHECKIN_STATE_LABEL: Record<CheckInState, string> = {
  off: 'No check-ins',
  not_scheduled: 'No schedule',
  no_check_in: 'No check-in yet',
  on_time: 'On time',
  due: 'Due today',
  overdue: 'Overdue',
};
