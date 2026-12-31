'use server';

import { revalidatePath } from 'next/cache';
import { userMessage } from '@/lib/errors';
import type { FormState } from '@/lib/form-state';
import { readAnswers, validateAnswers, type QuestionDef, type QuestionType } from '@/lib/forms';
import { isUuid, readString } from '@/lib/input';
import { CLIENT_MEDIA_BUCKET } from '@/lib/media/storage';
import { supabaseMediaStorage } from '@/lib/media/supabase';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

// The coach changes the answers of one weekly check-in. The answers are checked with the same rules the client's form
// uses, then the database replaces them. Photos stay as the client sent them.
export async function updateCheckInAnswers(_state: FormState, formData: FormData): Promise<FormState> {
  await requireCoach();
  const id = readString(formData, 'id');
  if (!isUuid(id)) return { error: 'That check-in could not be found.' };

  const supabase = await createClient();
  const { data: submission, error: submissionError } = await supabase
    .from('form_submissions')
    .select('form_id')
    .eq('id', id)
    .maybeSingle();
  if (submissionError || !submission) return { error: 'That check-in could not be found.' };

  const { data: rows, error: questionsError } = await supabase
    .from('form_questions')
    .select('id, type, label, required, options, min_value, max_value, unit, config')
    .eq('form_id', submission.form_id as string)
    .order('position');
  if (questionsError) return { error: 'Could not load the check-in. Try again.' };
  const questions: QuestionDef[] = (rows ?? []).map((row) => ({
    id: row.id as string,
    type: row.type as QuestionType,
    label: row.label as string,
    required: row.required as boolean,
    options: (row.options as string[] | null) ?? [],
    min: row.min_value === null ? null : Number(row.min_value),
    max: row.max_value === null ? null : Number(row.max_value),
    unit: (row.unit as string | null) ?? null,
    config: (row.config as Record<string, unknown> | null) ?? {},
  }));

  const answers = readAnswers(formData, questions);
  const checked = validateAnswers(questions, answers);
  if (!checked.ok) return { error: 'Check the highlighted answers.', fieldErrors: checked.errors };

  const { error } = await supabase.rpc('coach_replace_check_in_answers', { p_submission_id: id, p_answers: answers });
  if (error) return { error: userMessage(error, 'Could not save the changes. Try again.') };

  revalidatePath('/coach/check-ins');
  return { message: 'Saved.' };
}

// The coach deletes one weekly check-in, with its answers. Its photos are then taken out of storage.
export async function deleteCheckIn(_state: FormState, formData: FormData): Promise<FormState> {
  await requireCoach();
  const id = readString(formData, 'id');
  if (!isUuid(id)) return { error: 'That check-in could not be found.' };

  const supabase = await createClient();
  // The photo paths are read before the check-in goes, because its answers go with it.
  const { data: answers } = await supabase.from('form_answers').select('value_json').eq('submission_id', id);
  const paths: string[] = [];
  for (const row of answers ?? []) {
    if (!Array.isArray(row.value_json)) continue;
    for (const item of row.value_json) {
      if (typeof item === 'object' && item !== null && typeof (item as { path?: unknown }).path === 'string') {
        paths.push((item as { path: string }).path);
      }
    }
  }

  const { error } = await supabase.rpc('coach_delete_check_in', { p_submission_id: id });
  if (error) return { error: userMessage(error, 'Could not delete the check-in. Try again.') };
  if (paths.length > 0) await supabaseMediaStorage(supabase, CLIENT_MEDIA_BUCKET).remove(paths);

  revalidatePath('/coach/check-ins');
  return { message: 'Deleted.' };
}
