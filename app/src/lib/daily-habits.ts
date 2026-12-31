import { weightForDisplay } from './client-settings';
import type { WeightUnit } from './constants';
import { addDays } from './dates';

// The daily habits page (the client's daily log) and the coach's copy of it. A day counts as logged when the client sent
// the daily habits form for it, or when the fixed daily log has a row for it.

export const STRIP_DAYS = 7;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export type DayCell = { iso: string; weekday: string; dayOfMonth: number; logged: boolean; selected: boolean };

// The seven days that end on the selected day, oldest first, so the selected day is the last tile.
export function weekStrip(selected: string, logged: ReadonlySet<string>): DayCell[] {
  return Array.from({ length: STRIP_DAYS }, (_, index) => {
    const iso = addDays(selected, index - (STRIP_DAYS - 1));
    const date = new Date(`${iso}T00:00:00Z`);
    return {
      iso,
      weekday: WEEKDAYS[date.getUTCDay()],
      dayOfMonth: date.getUTCDate(),
      logged: logged.has(iso),
      selected: iso === selected,
    };
  });
}

// One row of the fixed daily log, as the database returns it.
export type DailyLogRow = {
  log_date: string;
  weight_kg: number | string | null;
  sleep_hours: number | string | null;
  energy: number | null;
  mood: number | null;
  notes: string | null;
};

// The answers of a fixed daily log row as "Label: value" lines, in the client's weight unit. Blank values are left out.
export function dailyLogLines(row: DailyLogRow, unit: WeightUnit): string[] {
  const lines: string[] = [];
  if (row.weight_kg != null) lines.push(`Weight: ${weightForDisplay(Number(row.weight_kg), unit)} ${unit}`);
  if (row.sleep_hours != null) lines.push(`Sleep: ${Number(row.sleep_hours)} h`);
  if (row.energy != null) lines.push(`Energy: ${row.energy} of 10`);
  if (row.mood != null) lines.push(`Mood: ${row.mood} of 10`);
  if (row.notes) lines.push(`Notes: ${row.notes}`);
  return lines;
}

// The coach's list of days, newest first, with at most `limit` days. A day the client sent on the daily habits form
// wins over the fixed log's row for the same day, so no day is listed twice.
export function mergeDailyDays<T extends { forDate: string }>(fromForms: T[], fromLog: T[], limit: number): T[] {
  const sent = new Set(fromForms.map((entry) => entry.forDate));
  return [...fromForms, ...fromLog.filter((entry) => !sent.has(entry.forDate))]
    .sort((a, b) => (a.forDate < b.forDate ? 1 : a.forDate > b.forDate ? -1 : 0))
    .slice(0, limit);
}
