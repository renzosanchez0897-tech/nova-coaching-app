import { isIsoDate } from './dates';

// Validation for the supplement and habit library and for assignments. The database repeats the length rules
// (supplements, habits and their assignments), and it is the authority.

export const ITEM_NAME_MAX = 80;
export const DOSE_MAX = 80;
export const TIMING_MAX = 80;
export const SUPPLEMENT_NOTES_MAX = 500;
export const HABIT_DESCRIPTION_MAX = 300;

export type Checked<T> = { ok: true; value: T } | { ok: false; error: string };

// Length in characters as Postgres counts them (code points), not UTF-16 units.
function charLength(text: string): number {
  return Array.from(text).length;
}

// A name is required, and is trimmed before it is checked.
export function validateName(input: string): Checked<string> {
  const name = input.trim();
  if (name === '') return { ok: false, error: 'Enter a name.' };
  if (charLength(name) > ITEM_NAME_MAX) return { ok: false, error: `Use ${ITEM_NAME_MAX} characters or fewer.` };
  return { ok: true, value: name };
}

// A dose is required for an assignment. It is free text, such as "2000 IU" or "one scoop".
export function validateDose(input: string): Checked<string> {
  const dose = input.trim();
  if (dose === '') return { ok: false, error: 'Enter a dose.' };
  if (charLength(dose) > DOSE_MAX) return { ok: false, error: `Use ${DOSE_MAX} characters or fewer.` };
  return { ok: true, value: dose };
}

// Optional text. Blank becomes null. Anything over the limit is refused.
export function validateOptional(input: string, max: number, label: string): Checked<string | null> {
  const text = input.trim();
  if (text === '') return { ok: true, value: null };
  if (charLength(text) > max) return { ok: false, error: `${label} must be ${max} characters or fewer.` };
  return { ok: true, value: text };
}

// The dates of an assignment. The end is optional: blank means the assignment stays open.
export function validateSchedule(startsOn: string, endsOn: string): Checked<{ startsOn: string; endsOn: string | null }> {
  if (!isIsoDate(startsOn)) return { ok: false, error: 'Enter a start date.' };
  if (endsOn.trim() === '') return { ok: true, value: { startsOn, endsOn: null } };
  if (!isIsoDate(endsOn)) return { ok: false, error: 'Enter a valid end date.' };
  if (endsOn < startsOn) return { ok: false, error: 'The end date cannot be before the start date.' };
  return { ok: true, value: { startsOn, endsOn } };
}

// The new end date of an assignment that is already running. Required, and on or after its start.
export function validateEndDate(startsOn: string, endsOn: string): Checked<string> {
  if (!isIsoDate(endsOn)) return { ok: false, error: 'Enter an end date.' };
  if (isIsoDate(startsOn) && endsOn < startsOn) return { ok: false, error: 'The end date cannot be before the start date.' };
  return { ok: true, value: endsOn };
}
