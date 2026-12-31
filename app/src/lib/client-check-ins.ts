import {
  checkInFromAnswers,
  checkInSummary,
  keyedQuestions,
  WIZARD_KEYS,
  type AnswerRow,
  type CheckInValues,
  type KeyedQuestion,
  type Units,
  type WizardKey,
} from '@/lib/check-in-wizard';
import { checkInSchedule, checkInStreakWeeks } from '@/lib/client-home';
import { loadAssignedForm, loadFormFor, type AssignedForm } from '@/lib/client-forms-data';
import { isWeightUnit } from '@/lib/constants';
import { trackerList, type Tracker } from '@/lib/daily-log-trackers';
import { addDays, weekStartOf } from '@/lib/dates';
import type { createClient } from '@/lib/supabase/server';

type ClientSupabase = Awaited<ReturnType<typeof createClient>>;

// The Check-In tab's reads. Row-level security keeps every read to the signed-in client's own rows.

export type CheckInSettings = {
  enabled: boolean;
  day: string | null;
  everyWeeks: number | null;
  startOn: string | null;
  trackers: Tracker[];
};

export async function loadCheckInSettings(supabase: ClientSupabase, clientId: string): Promise<CheckInSettings> {
  const { data, error } = await supabase
    .from('clients')
    .select('checkin_day, checkin_every_weeks, checkins_enabled, checkins_start_on, daily_log_trackers')
    .eq('id', clientId)
    .single();
  if (error) throw error;
  const row = data as {
    checkin_day: string | null;
    checkin_every_weeks: number | null;
    checkins_enabled: boolean;
    checkins_start_on: string | null;
    daily_log_trackers: string[] | null;
  };
  return {
    enabled: row.checkins_enabled,
    day: row.checkin_day,
    everyWeeks: row.checkin_every_weeks,
    startOn: row.checkins_start_on,
    trackers: trackerList(row.daily_log_trackers),
  };
}

// The client's units. Without saved settings: pounds and inches, the app's default.
export async function loadClientUnits(supabase: ClientSupabase, clientId: string): Promise<Units> {
  const { data, error } = await supabase.from('client_preferences').select('weight_unit, body_unit').eq('client_id', clientId).maybeSingle();
  if (error) throw error;
  const row = data as { weight_unit: string; body_unit: string } | null;
  const weight = row && isWeightUnit(row.weight_unit) ? row.weight_unit : 'lb';
  const body = row?.body_unit === 'cm' || row?.body_unit === 'in' ? row.body_unit : weight === 'kg' ? 'cm' : 'in';
  return { weight, body };
}

// The form of one type assigned to the client. A client with none gets the account's default first (the check-in only
// while check-ins are on), so every client can check in without the coach assigning anything.
export async function assignedFormWithDefault(
  supabase: ClientSupabase,
  type: 'check_in' | 'daily_habits',
  forDate: string,
  checkInsOn: boolean,
): Promise<AssignedForm | null> {
  const form = await loadAssignedForm(supabase, type, forDate);
  if (form || (type === 'check_in' && !checkInsOn)) return form;
  const { data, error } = await supabase.rpc('ensure_my_check_in_forms');
  if (error) return null;
  // In Client view nothing is assigned; the account's defaults come back instead (see read-only-client.ts).
  if (Array.isArray(data)) {
    const standard = (data as { id: string; title: string; type: string }[]).find((row) => row.type === type);
    return standard ? loadFormFor(supabase, standard, forDate) : null;
  }
  return loadAssignedForm(supabase, type, forDate);
}

// "Bi-weekly report for your coach".
export function cadenceSubtitle(settings: CheckInSettings): string {
  if (!settings.enabled) return 'Check-ins are off for now';
  const every = checkInSchedule(settings.day, settings.everyWeeks)?.everyWeeks ?? null;
  if (every === 1) return 'Weekly report for your coach';
  if (every === 2) return 'Bi-weekly report for your coach';
  if (every !== null) return `A report for your coach every ${every} weeks`;
  return 'Your report for your coach';
}

// The workouts to pick from: the names of the client's workouts from two weeks back to a week ahead.
export async function loadWorkoutNames(supabase: ClientSupabase, date: string): Promise<string[]> {
  const { data, error } = await supabase
    .from('assignments')
    .select('workout_name')
    .gte('assigned_on', addDays(date, -14))
    .lte('assigned_on', addDays(date, 7));
  if (error) throw error;
  const names = new Set<string>();
  for (const row of (data ?? []) as { workout_name: string | null }[]) {
    const name = row.workout_name?.trim();
    if (name) names.add(name);
  }
  return [...names].sort((a, b) => a.localeCompare(b));
}

// The answers of a list of submissions, by submission.
export async function answersBySubmission(supabase: ClientSupabase, ids: readonly string[]): Promise<Map<string, AnswerRow[]>> {
  const out = new Map<string, AnswerRow[]>();
  if (ids.length === 0) return out;
  const { data, error } = await supabase
    .from('form_answers')
    .select('submission_id, question_id, value_number, value_text, value_json')
    .in('submission_id', [...ids]);
  if (error) throw error;
  for (const row of (data ?? []) as (AnswerRow & { submission_id: string })[]) {
    const list = out.get(row.submission_id) ?? [];
    list.push(row);
    out.set(row.submission_id, list);
  }
  return out;
}

export type PastCheckIn = { id: string; date: string; reviewed: boolean; values: CheckInValues; summary: string };

const HISTORY = 26;

export type CheckInTab =
  | { state: 'off' }
  | { state: 'none' }
  | { state: 'custom'; form: AssignedForm; weekStart: string }
  | {
      state: 'wizard';
      formId: string;
      questions: Record<WizardKey, KeyedQuestion>;
      units: Units;
      history: PastCheckIn[];
      thisWeek: PastCheckIn | null;
      streakWeeks: number;
      lastWeight: string | null;
      workouts: string[];
    };

// Everything the Check-In view shows for `today`, the client's own date.
export async function loadCheckInTab(supabase: ClientSupabase, clientId: string, today: string, settings: CheckInSettings): Promise<CheckInTab> {
  if (!settings.enabled) return { state: 'off' };
  const weekStart = weekStartOf(today);
  const form = await assignedFormWithDefault(supabase, 'check_in', weekStart, true);
  if (!form) return { state: 'none' };
  const questions = keyedQuestions(form.questions, WIZARD_KEYS);
  if (!questions) return { state: 'custom', form, weekStart };

  const [units, workouts, submissionsResult] = await Promise.all([
    loadClientUnits(supabase, clientId),
    loadWorkoutNames(supabase, today),
    supabase.from('form_submissions').select('id, for_date, reviewed_at').eq('form_id', form.id).order('for_date', { ascending: false }).limit(HISTORY),
  ]);
  if (submissionsResult.error) throw submissionsResult.error;
  const submissions = (submissionsResult.data ?? []) as { id: string; for_date: string; reviewed_at: string | null }[];
  const answers = await answersBySubmission(
    supabase,
    submissions.map((row) => row.id),
  );

  const history: PastCheckIn[] = submissions.map((row) => {
    const values = checkInFromAnswers(answers.get(row.id) ?? [], questions, units);
    return { id: row.id, date: row.for_date, reviewed: row.reviewed_at !== null, values, summary: checkInSummary(values, units) };
  });
  const everyWeeks = checkInSchedule(settings.day, settings.everyWeeks)?.everyWeeks ?? 1;

  return {
    state: 'wizard',
    formId: form.id,
    questions,
    units,
    history,
    thisWeek: history.find((item) => weekStartOf(item.date) === weekStart) ?? null,
    streakWeeks: checkInStreakWeeks(
      history.map((item) => item.date),
      everyWeeks,
      today,
    ),
    lastWeight: history.find((item) => item.values.weight !== '')?.values.weight ?? null,
    workouts,
  };
}
