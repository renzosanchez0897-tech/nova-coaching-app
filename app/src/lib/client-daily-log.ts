import { keyedQuestions, type KeyedQuestion } from '@/lib/check-in-wizard';
import { answersBySubmission, assignedFormWithDefault, loadClientUnits, loadWorkoutNames, type CheckInSettings } from '@/lib/client-check-ins';
import type { AssignedForm } from '@/lib/client-forms-data';
import { loadMealPlanDay } from '@/lib/client-meal-plan';
import type { WeightUnit } from '@/lib/constants';
import { DAILY_KEYS, dailyFromAnswers, dailySummary, emptyDaily, type DailyKey, type DailyValues, type Tracker } from '@/lib/daily-log-trackers';
import type { PlanMeal } from '@/lib/meal-plan-day';
import type { createClient } from '@/lib/supabase/server';

type ClientSupabase = Awaited<ReturnType<typeof createClient>>;

// The Daily Log view's reads. Row-level security keeps every read to the signed-in client's own rows.

export type DailyEntry = { date: string; summary: string; notes: string };
// A supplement or habit for the day, ticked in its own table.
export type TickItem = { id: string; name: string; detail: string | null; done: boolean };

export type DailyTab =
  | { state: 'none' }
  | { state: 'custom'; form: AssignedForm }
  | {
      state: 'trackers';
      formId: string;
      questions: Record<DailyKey, KeyedQuestion>;
      unit: WeightUnit;
      trackers: Tracker[];
      values: DailyValues;
      sent: boolean;
      history: DailyEntry[];
      workouts: string[];
      meals: { meals: PlanMeal[]; ticked: string[]; editable: boolean } | null;
      supplements: TickItem[];
      habits: TickItem[];
    };

const HISTORY = 7;

// `date` is the day shown; Recent history is the last seven entries up to `until`, the client's today.
export async function loadDailyTab(
  supabase: ClientSupabase,
  clientId: string,
  date: string,
  settings: CheckInSettings,
  until: string = date,
): Promise<DailyTab> {
  const form = await assignedFormWithDefault(supabase, 'daily_habits', date, settings.enabled);
  if (!form) return { state: 'none' };
  const questions = keyedQuestions(form.questions, DAILY_KEYS);
  if (!questions) return { state: 'custom', form };

  const on = new Set(settings.trackers);
  const [units, workouts, submissionsResult, shownResult, supplementsResult, habitsResult, mealDay] = await Promise.all([
    loadClientUnits(supabase, clientId),
    on.has('workout') ? loadWorkoutNames(supabase, date) : Promise.resolve([]),
    supabase.from('form_submissions').select('id, for_date').eq('form_id', form.id).lte('for_date', until).order('for_date', { ascending: false }).limit(HISTORY),
    supabase.from('form_submissions').select('id, for_date').eq('form_id', form.id).eq('for_date', date).maybeSingle(),
    supabase.rpc('my_supplement_items', { p_on: date }),
    supabase.rpc('my_habit_items', { p_on: date }),
    on.has('meals') ? loadMealPlanDay(supabase, clientId, date) : Promise.resolve(null),
  ]);
  for (const result of [submissionsResult, shownResult, supplementsResult, habitsResult]) {
    if (result.error) throw result.error;
  }

  const submissions = (submissionsResult.data ?? []) as { id: string; for_date: string }[];
  const shown = (shownResult.data as { id: string; for_date: string } | null) ?? null;
  const answers = await answersBySubmission(supabase, [...new Set([...submissions.map((row) => row.id), ...(shown ? [shown.id] : [])])]);
  const values = shown ? dailyFromAnswers(answers.get(shown.id) ?? [], questions, units.weight) : emptyDaily();
  const history = submissions.map((row) => {
      const entry = dailyFromAnswers(answers.get(row.id) ?? [], questions, units.weight);
      return { date: row.for_date, summary: dailySummary(entry, units.weight), notes: entry.notes };
    });

  const supplements: TickItem[] = ((supplementsResult.data ?? []) as { assignment_id: string; item_name: string; dose: string; timing: string | null; taken: boolean }[]).map(
    (row) => ({
      id: row.assignment_id,
      name: row.item_name,
      detail: [row.dose, row.timing].filter((part): part is string => Boolean(part)).join(' · ') || null,
      done: row.taken,
    }),
  );
  const habits: TickItem[] = ((habitsResult.data ?? []) as { assignment_id: string; item_name: string; description: string | null; done: boolean }[]).map((row) => ({
    id: row.assignment_id,
    name: row.item_name,
    detail: row.description,
    done: row.done,
  }));

  return {
    state: 'trackers',
    formId: form.id,
    questions,
    unit: units.weight,
    trackers: settings.trackers,
    values,
    sent: shown !== null,
    history,
    workouts,
    meals: mealDay && mealDay.meals.length > 0 ? { meals: mealDay.meals, ticked: mealDay.ticked, editable: mealDay.editable } : null,
    supplements,
    habits,
  };
}
