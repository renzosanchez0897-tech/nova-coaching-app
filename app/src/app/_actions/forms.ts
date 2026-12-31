'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { isIsoDate } from '@/lib/dates';
import { declaredVideoMatches, ownedPhotoPath, sniffVideo } from '@/lib/media/check-in-photos';
import { CLIENT_MEDIA_BUCKET } from '@/lib/media/storage';
import { supabaseMediaStorage, type SupabaseServerClient } from '@/lib/media/supabase';
import { PHOTO_LIMIT_BYTES, VIDEO_LIMIT_BYTES } from '@/lib/media/limits';
import { sniffPhoto } from '@/lib/import/values';
import { userMessage } from '@/lib/errors';
import type { FormState } from '@/lib/form-state';
import {
  FORM_LIMITS,
  canDeleteForm,
  isBuilderQuestionType,
  isFormType,
  readAnswers,
  readQuestionDrafts,
  validateAnswers,
  validateQuestionDraft,
  type QuestionDef,
  type QuestionType,
} from '@/lib/forms';
import { isUuid, readString } from '@/lib/input';
import { requireClient, requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

// Every text field echoes back so the form keeps what was typed when there is an error.
function echoValues(formData: FormData): Record<string, string> {
  const values: Record<string, string> = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === 'string') values[key] = value;
  }
  return values;
}

// A coach creates a form with up to six questions. Blank question rows are skipped.
export async function createForm(_state: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCoach();
  const title = readString(formData, 'title');
  const description = readString(formData, 'description');
  const type = readString(formData, 'type');
  const values = echoValues(formData);

  const fieldErrors: Record<string, string> = {};
  if (title === '' || title.length > FORM_LIMITS.title) {
    fieldErrors.title = `Enter a title, up to ${FORM_LIMITS.title} characters.`;
  }
  if (description.length > FORM_LIMITS.description) {
    fieldErrors.description = `Keep the description to ${FORM_LIMITS.description} characters.`;
  }
  if (!isFormType(type)) fieldErrors.type = 'Choose a form type.';

  const drafts = readQuestionDrafts(formData, FORM_LIMITS.questions);
  if (drafts.length === 0) return { error: 'Add at least one question.', values };

  const questions: {
    label: string;
    type: QuestionType;
    required: boolean;
    min: number | null;
    max: number | null;
    unit: string | null;
    options: string[];
    config?: Record<string, unknown>;
  }[] = [];
  for (const draft of drafts) {
    if (!isBuilderQuestionType(draft.type)) {
      fieldErrors[`q${draft.row}`] = 'Choose a question type.';
      continue;
    }
    const checked = validateQuestionDraft(draft);
    if (checked.ok) questions.push(checked.value);
    else fieldErrors[`q${draft.row}`] = checked.error;
  }
  if (Object.keys(fieldErrors).length > 0) return { fieldErrors, values };

  const supabase = await createClient();
  const { data: form, error: formError } = await supabase
    .from('forms')
    .insert({
      account_id: viewer.accountId,
      type,
      title,
      description: description === '' ? null : description,
      created_by: viewer.userId,
    })
    .select('id')
    .single();
  if (formError || !form) return { error: userMessage(formError, 'Could not save the form. Try again.'), values };

  const rows = questions.map((question, position) => ({
    account_id: viewer.accountId,
    form_id: form.id,
    position,
    type: question.type,
    label: question.label,
    required: question.required,
    options: question.options,
    unit: question.unit,
    min_value: question.min,
    max_value: question.max,
    config: question.config ?? {},
  }));
  const { error: questionError } = await supabase.from('form_questions').insert(rows);
  if (questionError) {
    // Do not leave a form with no questions behind.
    await supabase.from('forms').delete().eq('id', form.id);
    return { error: userMessage(questionError, 'Could not save the questions. Try again.'), values };
  }

  revalidatePath('/coach/forms');
  redirect(`/coach/forms/${form.id}`);
}

// A coach deletes a form they made. The default forms are refused. A form that clients have answered is kept: the database
// refuses to delete it, and the coach is told to archive it instead. A form with no answers goes with its questions and
// its assignments.
export async function deleteForm(formId: string): Promise<FormState> {
  await requireCoach();
  if (!isUuid(formId)) return { error: 'That form could not be found.' };

  const supabase = await createClient();
  const { data: form, error: readError } = await supabase.from('forms').select('id, system_key').eq('id', formId).maybeSingle();
  if (readError) return { error: userMessage(readError, 'Could not delete the form. Try again.') };
  if (!form) return { error: 'That form could not be found.' };
  if (!canDeleteForm(form.system_key as string | null)) return { error: 'The default forms cannot be deleted.' };

  const { data, error } = await supabase.from('forms').delete().eq('id', formId).select('id');
  if (error) {
    if (error.code === '23503') return { error: 'Clients have answered this form, so it cannot be deleted. Archive it instead.' };
    return { error: userMessage(error, 'Could not delete the form. Try again.') };
  }
  if (!data || data.length === 0) return { error: 'That form could not be found.' };

  revalidatePath('/coach/forms');
  return { message: 'Form deleted.' };
}

// A coach assigns a form to one or more clients of the form's account. The database refuses other accounts.
export async function assignForm(_state: FormState, formData: FormData): Promise<FormState> {
  await requireCoach();
  const formId = readString(formData, 'formId');
  if (!isUuid(formId)) return { error: 'That form could not be found.' };
  const clientIds = formData.getAll('clientId').filter((value): value is string => typeof value === 'string' && isUuid(value));
  if (clientIds.length === 0) return { error: 'Choose at least one client.' };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('assign_form', { p_form_id: formId, p_client_ids: clientIds });
  if (error) return { error: userMessage(error, 'Could not assign the form. Try again.') };

  revalidatePath(`/coach/forms/${formId}`);
  const count = Number(data ?? clientIds.length);
  return { message: `Assigned to ${count} client${count === 1 ? '' : 's'}.` };
}

// Each photo or video in the answers must be a real file the client uploaded, of a sensible size: the bytes are read back
// from storage and the type is taken from them, not from the browser's word. A file that fails is taken back out of storage.
async function checkSubmittedMedia(
  supabase: SupabaseServerClient,
  viewer: { accountId: string; clientId: string },
  questions: QuestionDef[],
  answers: Record<string, unknown>,
): Promise<string | null> {
  const storage = supabaseMediaStorage(supabase, CLIENT_MEDIA_BUCKET);
  for (const question of questions) {
    if ((question.type !== 'photo' && question.type !== 'video') || !Array.isArray(answers[question.id])) continue;
    const noun = question.type === 'video' ? 'video' : 'photo';
    for (const upload of answers[question.id] as { path?: unknown }[]) {
      if (typeof upload.path !== 'string' || !ownedPhotoPath(upload.path, viewer.accountId, viewer.clientId)) {
        return `A ${noun} could not be found. Add it again.`;
      }
      const info = await storage.info(upload.path);
      if (info === null) return `A ${noun} did not arrive. Add it again.`;
      const bytes = await storage.download(upload.path).catch(() => null);
      const declared = (info.contentType ?? '').split(';')[0].trim().toLowerCase();
      const fits = bytes !== null && (question.type === 'video' ? videoFits(bytes, declared, info.size) : photoFits(bytes, declared, info.size));
      if (!fits) {
        await storage.remove([upload.path]);
        return question.type === 'video'
          ? 'A video is not an mp4, mov or webm file under 100 MB. Add it again.'
          : 'A photo is not a jpeg, png or webp image. Add it again.';
      }
    }
  }
  return null;
}

function photoFits(bytes: Uint8Array, declared: string, size: number): boolean {
  const sniffed = sniffPhoto(bytes);
  return sniffed !== null && declared === sniffed && size <= PHOTO_LIMIT_BYTES;
}

function videoFits(bytes: Uint8Array, declared: string, size: number): boolean {
  const family = sniffVideo(bytes);
  return family !== null && declaredVideoMatches(family, declared) && size >= 1 && size <= VIDEO_LIMIT_BYTES;
}

// The linked client submits an assigned form for a date. Answers are checked here first, then again in the database.
export async function submitForm(_state: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireClient();
  const formId = readString(formData, 'formId');
  const forDate = readString(formData, 'forDate');
  const values = echoValues(formData);
  if (!isUuid(formId) || !isIsoDate(forDate)) return { error: 'Open the form again from Today.', values };

  const supabase = await createClient();
  const { data: rows, error: readError } = await supabase
    .from('form_questions')
    .select('id, type, label, required, options, min_value, max_value, unit, config')
    .eq('form_id', formId)
    .order('position');
  if (readError) return { error: 'Could not load the form. Try again.', values };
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
  if (questions.length === 0) return { error: 'This form is not available.', values };

  const answers = readAnswers(formData, questions);
  const checked = validateAnswers(questions, answers);
  if (!checked.ok) return { fieldErrors: checked.errors, values };

  const mediaProblem = await checkSubmittedMedia(supabase, viewer, questions, answers);
  if (mediaProblem) return { error: mediaProblem, values };

  const { error } = await supabase.rpc('submit_form', { p_form_id: formId, p_answers: answers, p_for_date: forDate });
  if (error) return { error: userMessage(error, 'Could not save your answers. Try again.'), values };

  // The welcome questions are the first thing after sign-in. Once they are sent, the app opens on Today.
  const { data: sent } = await supabase.from('forms').select('system_key').eq('id', formId).maybeSingle();
  revalidatePath('/app/today');
  revalidatePath('/app/checkin');
  revalidatePath('/app/daily-log');
  if ((sent as { system_key: string | null } | null)?.system_key === 'client_intake') redirect('/app/today');
  return { message: 'Thank you. Your answers are saved.' };
}
