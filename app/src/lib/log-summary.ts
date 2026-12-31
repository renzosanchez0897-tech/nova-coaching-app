import { addDays } from './dates';

// The coach's logs summary: one row per day, newest first, and one cell per assignment.
export const SUMMARY_DAYS = 14;

// The days from endDate back, newest first. endDate is the last day of the summary.
export function summaryDays(endDate: string, days: number = SUMMARY_DAYS): string[] {
  return Array.from({ length: days }, (_, index) => addDays(endDate, -index));
}

// True when the assignment covers the day. A null end is open-ended.
export function coversDay(assignment: { startsOn: string; endsOn: string | null }, day: string): boolean {
  return day >= assignment.startsOn && (assignment.endsOn === null || day <= assignment.endsOn);
}

// The text for one cell. A day outside the assignment is a dash. A logged day shows the word for it (Taken, Done) or
// Not taken. A day inside the assignment with no log shows No entry.
export function summaryCell(
  assignment: { startsOn: string; endsOn: string | null },
  day: string,
  logged: boolean | undefined,
  yesWord: 'Taken' | 'Done',
): string {
  if (!coversDay(assignment, day)) return '–';
  if (logged === undefined) return 'No entry';
  return logged ? yesWord : 'Not taken';
}
