import { isIsoDate } from '@/lib/dates';
import { birthDateProblem, MIN_CLIENT_AGE } from '@/lib/age';
import { isMuscleGroup, type MuscleGroup } from '@/lib/constants';

// Value rules for the importer. Each function returns a value or a short code. Messages built from these codes
// name the column, never the value, so a message cannot carry personal data.

export type Parsed<T> = { ok: true; value: T } | { ok: false; code: string };

export const LB_TO_KG = 0.45359237;
export const IN_TO_CM = 2.54;
export const MAX_PHOTO_BYTES = 15 * 1024 * 1024;

export const METRICS = ['weight', 'body_fat', 'waist', 'hips', 'chest', 'arm', 'thigh'] as const;
export type Metric = (typeof METRICS)[number];

export const UNITS_BY_METRIC: Record<Metric, readonly string[]> = {
  weight: ['kg', 'lb'],
  body_fat: ['%'],
  waist: ['cm', 'in'],
  hips: ['cm', 'in'],
  chest: ['cm', 'in'],
  arm: ['cm', 'in'],
  thigh: ['cm', 'in'],
};

// Canonical sanity ranges, in the stored unit (kg, %, cm).
export const CANONICAL_RANGE: Record<Metric, [number, number]> = {
  weight: [20, 500],
  body_fat: [1, 70],
  waist: [10, 300],
  hips: [10, 300],
  chest: [10, 300],
  arm: [10, 300],
  thigh: [10, 300],
};

export const SEXES = ['female', 'male', 'other', 'prefer_not_to_say'] as const;
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

export function clean(value: string | undefined | null): string {
  return (value ?? '').trim();
}

export function optionalText(value: string | undefined | null, max: number): Parsed<string | null> {
  const text = clean(value);
  if (text === '') return { ok: true, value: null };
  if (Array.from(text).length > max) return { ok: false, code: 'too_long' };
  return { ok: true, value: text };
}

export function requiredText(value: string | undefined | null, max: number): Parsed<string> {
  const text = clean(value);
  if (text === '') return { ok: false, code: 'required' };
  if (Array.from(text).length > max) return { ok: false, code: 'too_long' };
  return { ok: true, value: text };
}

export function parseDate(value: string | undefined | null): Parsed<string> {
  const text = clean(value);
  if (text === '') return { ok: false, code: 'required' };
  if (!isIsoDate(text)) return { ok: false, code: 'bad_date' };
  return { ok: true, value: text };
}

export function parseOptionalDate(value: string | undefined | null): Parsed<string | null> {
  if (clean(value) === '') return { ok: true, value: null };
  const parsed = parseDate(value);
  return parsed.ok ? { ok: true, value: parsed.value } : parsed;
}

// ISO 8601 in UTC, ending in Z. Anything else is refused, so a local time cannot slip in unnoticed.
export function parseUtcTimestamp(value: string | undefined | null): Parsed<string | null> {
  const text = clean(value);
  if (text === '') return { ok: true, value: null };
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z$/.test(text)) return { ok: false, code: 'bad_timestamp' };
  if (!Number.isFinite(Date.parse(text))) return { ok: false, code: 'bad_timestamp' };
  return { ok: true, value: text };
}

export function parseNumber(value: string | undefined | null): Parsed<number> {
  const text = clean(value);
  if (text === '') return { ok: false, code: 'required' };
  if (!/^-?\d+(\.\d+)?$/.test(text)) return { ok: false, code: 'bad_number' };
  return { ok: true, value: Number(text) };
}

export function parseOptionalNumber(value: string | undefined | null): Parsed<number | null> {
  if (clean(value) === '') return { ok: true, value: null };
  const parsed = parseNumber(value);
  return parsed.ok ? { ok: true, value: parsed.value } : parsed;
}

export function parseWholeNumber(value: string | undefined | null, min: number, max: number): Parsed<number> {
  const text = clean(value);
  if (text === '') return { ok: false, code: 'required' };
  if (!/^-?\d+$/.test(text)) return { ok: false, code: 'bad_number' };
  const number = Number(text);
  if (number < min || number > max) return { ok: false, code: 'out_of_range' };
  return { ok: true, value: number };
}

// An IANA time zone name, checked against the runtime's own list.
// The runtime also accepts some abbreviations (BST, EST). An IANA name is Region/City, or UTC.
export function isTimeZone(name: string): boolean {
  if (name !== 'UTC' && !/^[A-Za-z_]+(\/[A-Za-z_0-9+-]+)+$/.test(name)) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: name });
    return true;
  } catch {
    return false;
  }
}

export function parseTimeZone(value: string | undefined | null): Parsed<string | null> {
  const text = clean(value);
  if (text === '') return { ok: true, value: null };
  if (text.length > 64 || !isTimeZone(text)) return { ok: false, code: 'bad_timezone' };
  return { ok: true, value: text };
}

export function parseUnitPref(value: string | undefined | null): Parsed<'kg' | 'lb'> {
  const text = clean(value);
  if (text === '') return { ok: true, value: 'kg' };
  if (text === 'kg' || text === 'lb') return { ok: true, value: text };
  return { ok: false, code: 'bad_unit' };
}

export function parseSex(value: string | undefined | null): Parsed<string | null> {
  const text = clean(value);
  if (text === '') return { ok: true, value: null };
  if ((SEXES as readonly string[]).includes(text)) return { ok: true, value: text };
  return { ok: false, code: 'bad_value' };
}

export function parseMuscleGroup(value: string | undefined | null): Parsed<MuscleGroup> {
  const text = clean(value);
  if (text === '') return { ok: false, code: 'required' };
  return isMuscleGroup(text) ? { ok: true, value: text } : { ok: false, code: 'bad_value' };
}

// An exercise's group in the import: one of the nine, or Unassigned. A blank cell becomes Unassigned (the planner lists it).
export type ExerciseGroup = MuscleGroup | 'Unassigned';

export function parseExerciseGroup(value: string | undefined | null): Parsed<ExerciseGroup> {
  const text = clean(value);
  if (text === '') return { ok: true, value: 'Unassigned' };
  if (text === 'Unassigned') return { ok: true, value: 'Unassigned' };
  return isMuscleGroup(text) ? { ok: true, value: text } : { ok: false, code: 'bad_value' };
}

// The client's phase, the check-in day and the check-in interval. Blank means not given (null).
export const PHASES = ['active', 'paused', 'finished', 'on_hold', 'imported'] as const;
export const CHECKIN_DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;

export function parsePhase(value: string | undefined | null): Parsed<string | null> {
  const text = clean(value);
  if (text === '') return { ok: true, value: null };
  if ((PHASES as readonly string[]).includes(text)) return { ok: true, value: text };
  return { ok: false, code: 'bad_value' };
}

export function parseCheckinDay(value: string | undefined | null): Parsed<string | null> {
  const text = clean(value);
  if (text === '') return { ok: true, value: null };
  if ((CHECKIN_DAYS as readonly string[]).includes(text)) return { ok: true, value: text };
  return { ok: false, code: 'bad_value' };
}

export function parseCheckinEvery(value: string | undefined | null): Parsed<number | null> {
  const text = clean(value);
  if (text === '') return { ok: true, value: null };
  if (!/^\d+$/.test(text)) return { ok: false, code: 'bad_number' };
  const number = Number(text);
  return number >= 1 && number <= 4 ? { ok: true, value: number } : { ok: false, code: 'out_of_range' };
}

export function isMetric(value: string): value is Metric {
  return (METRICS as readonly string[]).includes(value);
}

// Converts a measurement to the stored unit (kg, %, cm), rounded to two decimals as the database keeps it.
export function toCanonical(metric: Metric, value: number, unit: string): number {
  let canonical = value;
  if (metric === 'weight' && unit === 'lb') canonical = value * LB_TO_KG;
  if (metric !== 'weight' && metric !== 'body_fat' && unit === 'in') canonical = value * IN_TO_CM;
  return Math.round(canonical * 100) / 100;
}

export function parseMeasurement(
  metric: Metric,
  value: string | undefined | null,
  unit: string | undefined | null,
): Parsed<{ original: number; unit: string; canonical: number }> {
  const number = parseNumber(value);
  if (!number.ok) return number;
  if (number.value <= 0) return { ok: false, code: 'out_of_range' };
  const unitText = clean(unit);
  if (!UNITS_BY_METRIC[metric].includes(unitText)) return { ok: false, code: 'bad_unit' };
  const canonical = toCanonical(metric, number.value, unitText);
  const [low, high] = CANONICAL_RANGE[metric];
  if (canonical < low || canonical > high) return { ok: false, code: 'out_of_range' };
  return { ok: true, value: { original: number.value, unit: unitText, canonical } };
}

// Age check on a client's birth date. The minimum age is PROVISIONAL: the app's rule is 18 or over, and the user has
// not yet answered whether imported clients under 18 may be imported. STUB until the user answers. The check
// refuses under-18 rows with the code under_minimum. A missing date is not an error: the caller flags needs_dob.
export function birthDateCheck(birthDate: string | null, today: string): 'ok' | 'missing' | 'future' | 'under_minimum' | 'invalid' {
  const problem = birthDateProblem(birthDate, today, MIN_CLIENT_AGE);
  return problem === null ? 'ok' : problem;
}

// Looks at the first bytes of a file and says what it is. Unknown bytes are not a photo.
export function sniffPhoto(bytes: Uint8Array): (typeof PHOTO_TYPES)[number] | null {
  const starts = (signature: number[], offset = 0) => signature.every((byte, index) => bytes[offset + index] === byte);
  if (starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (starts([0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (starts([0x52, 0x49, 0x46, 0x46]) && starts([0x57, 0x45, 0x42, 0x50], 8)) return 'image/webp';
  return null;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function parseEmail(value: string | undefined | null): Parsed<string | null> {
  const text = clean(value);
  if (text === '') return { ok: true, value: null };
  if (text.length > 200 || !EMAIL_PATTERN.test(text)) return { ok: false, code: 'bad_email' };
  return { ok: true, value: text };
}

// Grams for an item: above 0, up to 5000 (the database's limit).
export function parseGrams(value: string | undefined | null): Parsed<number> {
  const number = parseNumber(value);
  if (!number.ok) return number;
  if (number.value <= 0 || number.value > 5000) return { ok: false, code: 'out_of_range' };
  return number;
}
