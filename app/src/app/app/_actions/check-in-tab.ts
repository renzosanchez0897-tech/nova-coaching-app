'use server';

import { revalidatePath } from 'next/cache';
import { checkInAnswers, keyedQuestions, parseCheckInValues, WIZARD_KEYS, type KeyedQuestion } from '@/lib/check-in-wizard';
import { checkInSchedule, checkInStreakWeeks } from '@/lib/client-home';
import { loadCheckInSettings, loadClientUnits } from '@/lib/client-check-ins';
import { DAILY_KEYS, dailyAnswers, parseDailyValues } from '@/lib/daily-log-trackers';
import { isIsoDate } from '@/lib/dates';
import { userMessage } from '@/lib/errors';
import { isUuid } from '@/lib/input';
import { ownedPhotoPath } from '@/lib/media/check-in-photos';
import { requireClient } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

export type SaveResult =
  | { ok: true; streakWeeks: number }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

type ClientSupabase = Awaited<ReturnType<typeof createClient>>;

// The questions of a form assigned to the client. Row-level security returns none for any other form.
async function formQuestions(supabase: ClientSupabase, formId: string): Promise<KeyedQuestion[] | null> {
  const { data, error } = await supabase
    .from('form_questions')
    .select('id, type, label, options, min_value, max_value, config')
    .eq('form_id', formId)
    .order('position');
  if (error) return null;
  return (data ?? []).map((row) => ({
    id: row.id as string,
    type: row.type as string,
    label: row.label as string,
    options: (row.options as string[] | null) ?? [],
    min: row.min_value === null ? null : Number(row.min_value),
    max: row.max_value === null ? null : Number(row.max_value),
    config: (row.config as Record<string, unknown> | null) ?? {},
  }));
}

function revalidateTab() {
  revalidatePath('/app/checkin');
  revalidatePath('/app/daily-log');
  revalidatePath('/app/home');
  revalidatePath('/app/progress');
}

// Saves the 3-step check-in, new or changed. Weight and measurements arrive in the client's units and are stored in kg
// and cm. The database checks the form, the week, the photos and whether the coach has reviewed it.
export async function saveCheckIn(input: { formId: string; forDate: string; today: string; values: unknown }): Promise<SaveResult> {
  const viewer = await requireClient();
  if (!isUuid(input.formId) || !isIsoDate(input.forDate) || !isIsoDate(input.today)) return { ok: false, error: 'Open the check-in again.' };
  if (input.forDate > input.today) return { ok: false, error: 'Pick today or an earlier day.', fieldErrors: { date: 'Pick today or an earlier day.' } };

  const supabase = await createClient();
  const rows = await formQuestions(supabase, input.formId);
  const questions = rows ? keyedQuestions(rows, WIZARD_KEYS) : null;
  if (!questions) return { ok: false, error: 'This check-in is no longer open. Open the Check-In tab again.' };

  const values = parseCheckInValues(input.values);
  if (values.photos.some((photo) => !ownedPhotoPath(photo.path, viewer.accountId, viewer.clientId))) {
    return { ok: false, error: 'One of the photos could not be found. Add it again.' };
  }
  const units = await loadClientUnits(supabase, viewer.clientId);
  const checked = checkInAnswers(values, questions, units);
  if (!checked.ok) return { ok: false, error: 'Check the highlighted answers.', fieldErrors: checked.errors };

  const { error } = await supabase.rpc('submit_form', { p_form_id: input.formId, p_answers: checked.answers, p_for_date: input.forDate });
  if (error) {
    if (error.message === 'already_submitted') return { ok: false, error: 'You already sent a check-in this week. Edit that one instead.' };
    if (error.message === 'photo_missing') return { ok: false, error: 'One of the photos did not finish uploading. Add it again.' };
    return { ok: false, error: userMessage(error, 'Could not save your check-in. Try again.') };
  }
  revalidateTab();

  // The streak after this save, for the success sheet.
  const [settings, datesResult] = await Promise.all([
    loadCheckInSettings(supabase, viewer.clientId),
    supabase.from('form_submissions').select('for_date').eq('form_id', input.formId),
  ]);
  const dates = ((datesResult.data ?? []) as { for_date: string }[]).map((row) => row.for_date);
  const everyWeeks = checkInSchedule(settings.day, settings.everyWeeks)?.everyWeeks ?? 1;
  return { ok: true, streakWeeks: checkInStreakWeeks(dates, everyWeeks, input.today) };
}

// Saves one day of the Daily Log: the answers of the trackers the coach turned on, and the notes.
export async function saveDailyEntry(input: { formId: string; forDate: string; values: unknown }): Promise<SaveResult> {
  const viewer = await requireClient();
  if (!isUuid(input.formId) || !isIsoDate(input.forDate)) return { ok: false, error: 'Open the Daily Log again.' };

  const supabase = await createClient();
  const rows = await formQuestions(supabase, input.formId);
  const questions = rows ? keyedQuestions(rows, DAILY_KEYS) : null;
  if (!questions) return { ok: false, error: 'This Daily Log is no longer open. Open the Check-In tab again.' };

  const [units, settings] = await Promise.all([loadClientUnits(supabase, viewer.clientId), loadCheckInSettings(supabase, viewer.clientId)]);
  const checked = dailyAnswers(parseDailyValues(input.values), questions, units.weight, settings.trackers);
  if (!checked.ok) return { ok: false, error: 'Check the highlighted fields.', fieldErrors: checked.errors };
  if (Object.keys(checked.answers).length === 0) return { ok: false, error: 'Fill in at least one field first.' };

  const { error } = await supabase.rpc('submit_form', { p_form_id: input.formId, p_answers: checked.answers, p_for_date: input.forDate });
  if (error) {
    if (error.message === 'already_submitted') return { ok: false, error: 'Days older than two days can no longer be changed.' };
    return { ok: false, error: userMessage(error, 'Could not save your day. Try again.') };
  }
  revalidateTab();
  return { ok: true, streakWeeks: 0 };
}
