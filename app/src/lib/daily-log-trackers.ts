import { weightForDisplay } from '@/lib/client-settings';
import type { WeightUnit } from '@/lib/constants';
import { kgFromDisplay, numberText, type AnswerRow, type KeyedQuestion } from '@/lib/check-in-wizard';

// The Daily Log's trackers. The coach picks which ones a client sees; "meals" and "supplements" are ticks kept in
// their own tables, the rest are answers of the Daily Log form. Notes are always shown. Pure: no reads.

export const TRACKERS = ['weight', 'sleep', 'hrv', 'energy', 'mood', 'workout', 'meal_plan', 'meals', 'supplements'] as const;
export type Tracker = (typeof TRACKERS)[number];

export const TRACKER_LABELS: Record<Tracker, string> = {
  weight: 'Weight',
  sleep: 'Sleep',
  hrv: 'HRV',
  energy: 'Energy',
  mood: 'Mood',
  workout: 'Workout completed',
  meal_plan: 'Meal plan followed',
  meals: 'Meals today',
  supplements: 'Supplements',
};

export function isTracker(value: string): value is Tracker {
  return (TRACKERS as readonly string[]).includes(value);
}

// The trackers in their fixed order; anything unknown is dropped.
export function trackerList(values: readonly string[] | null | undefined): Tracker[] {
  const set = new Set(values ?? TRACKERS);
  return TRACKERS.filter((tracker) => set.has(tracker));
}

export const DAILY_KEYS = ['weight', 'sleep', 'energy', 'mood', 'notes', 'hrv', 'workout', 'meal_plan'] as const;
export type DailyKey = (typeof DAILY_KEYS)[number];

export type DailyValues = {
  weight: string; // in the client's unit
  sleep: string; // hours
  hrv: string; // ms
  energy: number | null;
  mood: number | null;
  workout: string;
  mealPlan: string;
  notes: string;
};

export const emptyDaily = (): DailyValues => ({ weight: '', sleep: '', hrv: '', energy: null, mood: null, workout: '', mealPlan: '', notes: '' });

export function dailyFromAnswers(rows: readonly AnswerRow[], questions: Record<DailyKey, KeyedQuestion>, unit: WeightUnit): DailyValues {
  const values = emptyDaily();
  const byQuestion = new Map(rows.map((row) => [row.question_id, row]));
  const number = (key: DailyKey) => {
    const row = byQuestion.get(questions[key].id);
    return row && row.value_number !== null ? Number(row.value_number) : null;
  };
  const text = (key: DailyKey) => byQuestion.get(questions[key].id)?.value_text ?? '';
  const kg = number('weight');
  if (kg !== null) values.weight = numberText(weightForDisplay(kg, unit));
  const sleep = number('sleep');
  if (sleep !== null) values.sleep = numberText(sleep);
  const hrv = number('hrv');
  if (hrv !== null) values.hrv = String(Math.round(hrv));
  values.energy = number('energy');
  values.mood = number('mood');
  values.workout = text('workout');
  values.mealPlan = text('meal_plan');
  values.notes = text('notes');
  return values;
}

export type DailyErrors = Partial<Record<DailyKey, string>>;

const parseNumber = (text: string): number | null => {
  const trimmed = text.trim().replace(',', '.');
  if (trimmed === '' || !/^\d+(\.\d+)?$/.test(trimmed)) return null;
  return Number(trimmed);
};

// The answers of one day, for the trackers the client sees. A hidden tracker sends nothing.
export function dailyAnswers(
  values: DailyValues,
  questions: Record<DailyKey, KeyedQuestion>,
  unit: WeightUnit,
  trackers: readonly Tracker[],
): { ok: true; answers: Record<string, unknown> } | { ok: false; errors: DailyErrors } {
  const on = new Set(trackers);
  const answers: Record<string, unknown> = {};
  const errors: DailyErrors = {};

  const range = (key: DailyKey, typed: string, toStored: (n: number) => number, message: string) => {
    if (typed.trim() === '') return;
    const parsed = parseNumber(typed);
    const stored = parsed === null ? null : toStored(parsed);
    const question = questions[key];
    if (stored === null || (question.min !== null && stored < question.min) || (question.max !== null && stored > question.max)) {
      errors[key] = message;
    } else {
      answers[question.id] = stored;
    }
  };

  if (on.has('weight')) {
    const min = questions.weight.min ?? 20;
    const max = questions.weight.max ?? 500;
    range('weight', values.weight, (n) => kgFromDisplay(n, unit), `Enter a weight from ${Math.ceil(weightForDisplay(min, unit))} to ${Math.floor(weightForDisplay(max, unit))} ${unit}.`);
  }
  if (on.has('sleep')) range('sleep', values.sleep, (n) => Math.round(n * 10) / 10, `Enter from 0 to ${questions.sleep.max ?? 24} hours.`);
  if (on.has('hrv')) range('hrv', values.hrv, (n) => Math.round(n), `Enter from ${questions.hrv.min ?? 1} to ${questions.hrv.max ?? 300} ms.`);
  for (const key of ['energy', 'mood'] as const) {
    const score = values[key];
    if (!on.has(key) || score === null) continue;
    if (!Number.isInteger(score) || score < 1 || score > 10) errors[key] = 'Pick a score from 1 to 10.';
    else answers[questions[key].id] = score;
  }
  if (on.has('workout')) {
    const workout = values.workout.trim();
    if (workout.length > 200 || /[\r\n]/.test(workout)) errors.workout = 'Pick a workout from the list.';
    else if (workout !== '') answers[questions.workout.id] = workout;
  }
  if (on.has('meal_plan') && values.mealPlan !== '') {
    if (!questions.meal_plan.options.includes(values.mealPlan)) errors.meal_plan = 'Pick an answer from the list.';
    else answers[questions.meal_plan.id] = values.mealPlan;
  }
  const notes = values.notes.trim();
  if (notes.length > 2000) errors.notes = 'Keep notes under 2000 characters.';
  else if (notes !== '') answers[questions.notes.id] = notes;

  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, answers };
}

// One line for Recent history: "165 lb · Sleep 7h · HRV 55 ms · Energy 7/10 · Mood 8/10 · Upper A".
export function dailySummary(values: DailyValues, unit: WeightUnit): string {
  const parts: string[] = [];
  if (values.weight !== '') parts.push(`${values.weight} ${unit}`);
  if (values.sleep !== '') parts.push(`Sleep ${values.sleep}h`);
  if (values.hrv !== '') parts.push(`HRV ${values.hrv} ms`);
  if (values.energy !== null) parts.push(`Energy ${values.energy}/10`);
  if (values.mood !== null) parts.push(`Mood ${values.mood}/10`);
  if (values.workout !== '') parts.push(values.workout);
  if (values.mealPlan !== '') parts.push(`Meal plan: ${values.mealPlan.toLowerCase()}`);
  return parts.length > 0 ? parts.join(' · ') : values.notes !== '' ? 'Notes only' : 'Nothing logged';
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const asText = (value: unknown, max: number) => (typeof value === 'string' ? value.slice(0, max) : '');
const asScore = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null);

// What the browser sent, read field by field. Anything of the wrong type becomes empty.
export function parseDailyValues(raw: unknown): DailyValues {
  if (!isRecord(raw)) return emptyDaily();
  return {
    weight: asText(raw.weight, 20),
    sleep: asText(raw.sleep, 20),
    hrv: asText(raw.hrv, 20),
    energy: asScore(raw.energy),
    mood: asScore(raw.mood),
    workout: asText(raw.workout, 201),
    mealPlan: asText(raw.mealPlan, 80),
    notes: asText(raw.notes, 2001),
  };
}
