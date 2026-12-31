import { bodyForDisplay, weightForDisplay, type BodyUnit } from '@/lib/client-settings';
import type { WeightUnit } from '@/lib/constants';

// The 3-step check-in and the Daily Log, as form questions with keys. The database stores weight in kg and body
// measurements in cm; the client types and reads them in their own units, converted once here. Pure: no reads.

export const SCALE_KEYS = ['energy', 'sleep_quality', 'stress', 'digestion', 'recovery'] as const;
export type ScaleKey = (typeof SCALE_KEYS)[number];
export const SCALE_LABELS: Record<ScaleKey, string> = {
  energy: 'Energy level',
  sleep_quality: 'Sleep quality',
  stress: 'Stress level',
  digestion: 'Digestion quality',
  recovery: 'Training recovery',
};

export const MEASUREMENT_KEYS = ['waist', 'hips', 'chest', 'arms', 'legs'] as const;
export type MeasurementKey = (typeof MEASUREMENT_KEYS)[number];
export const MEASUREMENT_LABELS: Record<MeasurementKey, string> = { waist: 'Waist', hips: 'Hips', chest: 'Chest', arms: 'Arms', legs: 'Legs' };

export const WIZARD_KEYS = [
  'weight', ...SCALE_KEYS, 'sleep_hours', 'symptoms', 'workout', 'meal_plan', 'photos', ...MEASUREMENT_KEYS, 'notes',
] as const;
export type WizardKey = (typeof WIZARD_KEYS)[number];

export const PHOTO_SLOTS = ['Front', 'Side', 'Back', 'Misc'] as const;
export const REST_DAY = 'No workout, rest day';
export const NOTES_MAX = 2000;
export const WORKOUT_MAX = 200;
export const SLEEP_HOURS_MAX = 12;

export type Units = { weight: WeightUnit; body: BodyUnit };

// A question as the app reads it, with its key.
export type KeyedQuestion = {
  id: string;
  type: string;
  label: string;
  options: string[];
  min: number | null;
  max: number | null;
  config: Record<string, unknown>;
};

export type AnswerRow = { question_id: string; value_number: number | string | null; value_text: string | null; value_json: unknown };

// The questions of a form by key, or null when the form lacks any of the keys (a coach's own form).
export function keyedQuestions<K extends string>(questions: readonly KeyedQuestion[], keys: readonly K[]): Record<K, KeyedQuestion> | null {
  const byKey = new Map<string, KeyedQuestion>();
  for (const question of questions) {
    const key = question.config.key;
    if (typeof key === 'string') byKey.set(key, question);
  }
  const out = {} as Record<K, KeyedQuestion>;
  for (const key of keys) {
    const question = byKey.get(key);
    if (!question) return null;
    out[key] = question;
  }
  return out;
}

const KG_PER_LB = 0.45359237;
const CM_PER_IN = 2.54;
const round2 = (value: number) => Math.round(value * 100) / 100;

// A typed weight to kg, to two decimals, so it comes back as the same number in the client's unit.
export function kgFromDisplay(value: number, unit: WeightUnit): number {
  return round2(unit === 'kg' ? value : value * KG_PER_LB);
}

export function cmFromDisplay(value: number, unit: BodyUnit): number {
  return round2(unit === 'cm' ? value : value * CM_PER_IN);
}

// "72.5" or "72" without a trailing zero.
export function numberText(value: number): string {
  return String(Math.round(value * 10) / 10);
}

export type Upload = { slot: string; path: string };

export type CheckInValues = {
  weight: string; // in the client's weight unit, as typed
  scales: Record<ScaleKey, number>;
  sleepHours: number;
  symptoms: string[];
  workout: string;
  mealPlan: string;
  photos: Upload[];
  measurements: Record<MeasurementKey, string>; // in the client's body unit, as typed
  notes: string;
};

export function emptyCheckIn(): CheckInValues {
  return {
    weight: '',
    scales: { energy: 5, sleep_quality: 5, stress: 5, digestion: 5, recovery: 5 },
    sleepHours: 7,
    symptoms: [],
    workout: '',
    mealPlan: '',
    photos: [],
    measurements: { waist: '', hips: '', chest: '', arms: '', legs: '' },
    notes: '',
  };
}

const uploadsOf = (json: unknown): Upload[] =>
  Array.isArray(json)
    ? json.flatMap((item) =>
        typeof item === 'object' && item !== null && typeof (item as { path?: unknown }).path === 'string'
          ? [{ path: (item as { path: string }).path, slot: typeof (item as { slot?: unknown }).slot === 'string' ? (item as { slot: string }).slot : '' }]
          : [],
      )
    : [];

// The saved answers of one check-in, in the client's units.
export function checkInFromAnswers(rows: readonly AnswerRow[], questions: Record<WizardKey, KeyedQuestion>, units: Units): CheckInValues {
  const values = emptyCheckIn();
  const byQuestion = new Map(rows.map((row) => [row.question_id, row]));
  const number = (key: WizardKey) => {
    const row = byQuestion.get(questions[key].id);
    return row && row.value_number !== null ? Number(row.value_number) : null;
  };
  const text = (key: WizardKey) => byQuestion.get(questions[key].id)?.value_text ?? '';
  const json = (key: WizardKey) => byQuestion.get(questions[key].id)?.value_json;

  const kg = number('weight');
  if (kg !== null) values.weight = numberText(weightForDisplay(kg, units.weight));
  for (const key of SCALE_KEYS) {
    const score = number(key);
    if (score !== null) values.scales[key] = score;
  }
  values.sleepHours = number('sleep_hours') ?? values.sleepHours;
  const symptoms = json('symptoms');
  values.symptoms = Array.isArray(symptoms) ? symptoms.filter((item): item is string => typeof item === 'string') : [];
  values.workout = text('workout');
  values.mealPlan = text('meal_plan');
  values.photos = uploadsOf(json('photos'));
  for (const key of MEASUREMENT_KEYS) {
    const cm = number(key);
    if (cm !== null) values.measurements[key] = numberText(bodyForDisplay(cm, units.body));
  }
  values.notes = text('notes');
  return values;
}

export type CheckInErrors = Partial<Record<WizardKey, string>>;

const parseNumber = (text: string): number | null => {
  const trimmed = text.trim().replace(',', '.');
  if (trimmed === '' || !/^\d+(\.\d+)?$/.test(trimmed)) return null;
  return Number(trimmed);
};

// The answers submit_form takes, by question id, from what the client typed. Ranges come from the questions, shown in
// the client's units.
export function checkInAnswers(
  values: CheckInValues,
  questions: Record<WizardKey, KeyedQuestion>,
  units: Units,
): { ok: true; answers: Record<string, unknown> } | { ok: false; errors: CheckInErrors } {
  const answers: Record<string, unknown> = {};
  const errors: CheckInErrors = {};

  if (values.weight.trim() !== '') {
    const typed = parseNumber(values.weight);
    const min = questions.weight.min ?? 20;
    const max = questions.weight.max ?? 500;
    const kg = typed === null ? null : kgFromDisplay(typed, units.weight);
    if (kg === null || kg < min || kg > max) {
      errors.weight = `Enter a weight from ${Math.ceil(weightForDisplay(min, units.weight))} to ${Math.floor(weightForDisplay(max, units.weight))} ${units.weight}.`;
    } else {
      answers[questions.weight.id] = kg;
    }
  }

  for (const key of SCALE_KEYS) {
    const score = values.scales[key];
    if (!Number.isInteger(score) || score < 1 || score > 10) errors[key] = 'Pick a score from 1 to 10.';
    else answers[questions[key].id] = score;
  }

  const hours = values.sleepHours;
  if (!Number.isFinite(hours) || hours < 0 || hours > SLEEP_HOURS_MAX || Math.round(hours * 2) !== hours * 2) {
    errors.sleep_hours = `Pick from 0 to ${SLEEP_HOURS_MAX} hours.`;
  } else {
    answers[questions.sleep_hours.id] = hours;
  }

  const symptoms = [...new Set(values.symptoms)];
  if (symptoms.some((symptom) => !questions.symptoms.options.includes(symptom))) errors.symptoms = 'Pick symptoms from the list.';
  else if (symptoms.length > 0) answers[questions.symptoms.id] = symptoms;

  const workout = values.workout.trim();
  if (workout.length > WORKOUT_MAX || /[\r\n]/.test(workout)) errors.workout = 'Pick a workout from the list.';
  else if (workout !== '') answers[questions.workout.id] = workout;

  if (values.mealPlan !== '') {
    if (!questions.meal_plan.options.includes(values.mealPlan)) errors.meal_plan = 'Pick an answer from the list.';
    else answers[questions.meal_plan.id] = values.mealPlan;
  }

  const slots = new Set<string>();
  for (const photo of values.photos) {
    if (!(PHOTO_SLOTS as readonly string[]).includes(photo.slot) || slots.has(photo.slot) || photo.path === '') {
      errors.photos = 'Add one photo for each spot.';
    }
    slots.add(photo.slot);
  }
  if (!errors.photos && values.photos.length > 0) {
    answers[questions.photos.id] = values.photos.map((photo) => ({ slot: photo.slot, path: photo.path }));
  }

  for (const key of MEASUREMENT_KEYS) {
    const textValue = values.measurements[key];
    if (textValue.trim() === '') continue;
    const typed = parseNumber(textValue);
    const question = questions[key];
    const cm = typed === null ? null : cmFromDisplay(typed, units.body);
    const min = question.min ?? 0;
    const max = question.max ?? 300;
    if (cm === null || cm < min || cm > max) {
      errors[key] = `Enter from ${Math.ceil(bodyForDisplay(min, units.body))} to ${Math.floor(bodyForDisplay(max, units.body))} ${units.body}.`;
    } else {
      answers[question.id] = cm;
    }
  }

  const notes = values.notes.trim();
  if (notes.length > NOTES_MAX) errors.notes = `Keep notes under ${NOTES_MAX} characters.`;
  else if (notes !== '') answers[questions.notes.id] = notes;

  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, answers };
}

// "7h" or "7.5h".
export const hoursText = (hours: number) => `${numberText(hours)}h`;

// One line for the list of check-ins: "Energy 7/10 · Sleep 7h · Stress 4/10 · 165 lb".
export function checkInSummary(values: CheckInValues, units: Units): string {
  const parts = [`Energy ${values.scales.energy}/10`, `Sleep ${hoursText(values.sleepHours)}`, `Stress ${values.scales.stress}/10`];
  if (values.weight !== '') parts.push(`${values.weight} ${units.weight}`);
  return parts.join(' · ');
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const asText = (value: unknown, max = 4000) => (typeof value === 'string' ? value.slice(0, max) : '');
const asNumber = (value: unknown, fallback: number) => (typeof value === 'number' && Number.isFinite(value) ? value : fallback);

// What the browser sent, read field by field into the shape above. Anything of the wrong type becomes empty, so the
// checks in checkInAnswers see only well-formed values.
export function parseCheckInValues(raw: unknown): CheckInValues {
  const values = emptyCheckIn();
  if (!isRecord(raw)) return values;
  values.weight = asText(raw.weight, 20);
  const scales = isRecord(raw.scales) ? raw.scales : {};
  for (const key of SCALE_KEYS) values.scales[key] = asNumber(scales[key], Number.NaN);
  values.sleepHours = asNumber(raw.sleepHours, Number.NaN);
  values.symptoms = Array.isArray(raw.symptoms) ? raw.symptoms.filter((item): item is string => typeof item === 'string').slice(0, 30) : [];
  values.workout = asText(raw.workout, WORKOUT_MAX + 1);
  values.mealPlan = asText(raw.mealPlan, 80);
  values.photos = Array.isArray(raw.photos)
    ? raw.photos.slice(0, PHOTO_SLOTS.length + 1).flatMap((item) => (isRecord(item) ? [{ slot: asText(item.slot, 20), path: asText(item.path, 400) }] : []))
    : [];
  const measurements = isRecord(raw.measurements) ? raw.measurements : {};
  for (const key of MEASUREMENT_KEYS) values.measurements[key] = asText(measurements[key], 20);
  values.notes = asText(raw.notes, NOTES_MAX + 1);
  return values;
}

// A plain number answer as the coach reads it: weight and body measurements in the account's units (they are stored
// in kg and cm), a score as "7/10", anything else with its question's unit.
export function coachNumberText(
  value: number,
  question: { type: string; unit: string | null; max: number | null; key: string | null },
  weightUnit: WeightUnit,
): string {
  if (question.key === 'weight' && question.unit === 'kg') return `${numberText(weightForDisplay(value, weightUnit))} ${weightUnit}`;
  if ((MEASUREMENT_KEYS as readonly string[]).includes(question.key ?? '') && question.unit === 'cm') {
    const body: BodyUnit = weightUnit === 'lb' ? 'in' : 'cm';
    return `${numberText(bodyForDisplay(value, body))} ${body}`;
  }
  if ((question.type === 'scale' || question.type === 'rating') && question.max !== null) return `${numberText(value)}/${numberText(question.max)}`;
  return question.unit ? `${numberText(value)} ${question.unit}` : numberText(value);
}
