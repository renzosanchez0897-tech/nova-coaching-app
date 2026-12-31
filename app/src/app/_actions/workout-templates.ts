'use server';

import { randomUUID } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { isMuscleGroup } from '@/lib/constants';
import { isIsoDate } from '@/lib/dates';
import { userMessage } from '@/lib/errors';
import { EXERCISE_VIDEO_BUCKET, exerciseVideoPath, exerciseVideoProblem, isExerciseVideoPath } from '@/lib/exercise-video';
import type { FormState } from '@/lib/form-state';
import { isUuid, readString } from '@/lib/input';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { loadLibraryPage, loadTemplateDraft } from '@/lib/workout-template-data';
import {
  copyBlockedMessage,
  validateNewExercise,
  validateTemplate,
  type LibraryExercise,
  type NewExerciseInput,
  type TemplateDraft,
  type TemplateErrors,
} from '@/lib/workout-templates';

// The coach's program templates: save, duplicate, delete, assign to a client, and the exercise library.

export type SaveTemplateResult =
  | { ok: true; id: string }
  | { ok: false; error?: string; errors?: TemplateErrors; firstDayKey?: string | null };

// Saves a template and all its days, groups and exercises in one call. The browser has checked it already; the same rules
// run here, because a browser check can be bypassed.
export async function saveWorkoutTemplate(input: { id: string | null; draft: TemplateDraft }): Promise<SaveTemplateResult> {
  const viewer = await requireCoach();
  if (input.id !== null && !isUuid(input.id)) return { ok: false, error: 'That template could not be found.' };

  const checked = validateTemplate(input.draft);
  if (!checked.ok) return { ok: false, errors: checked.errors, firstDayKey: checked.firstDayKey };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('save_workout_template', {
    p_account_id: viewer.accountId,
    p_template_id: input.id,
    p_name: checked.value.name,
    p_notes: checked.value.notes ?? '',
    p_days: checked.value.days,
  });
  if (error) return { ok: false, error: userMessage(error, 'Could not save the template. Try again.') };

  revalidatePath('/coach/templates');
  revalidatePath('/coach/workouts');
  return { ok: true, id: data as string };
}

// Deletes a template and its days. Workouts already given to clients are not changed.
export async function deleteWorkoutTemplate(formData: FormData): Promise<void> {
  await requireCoach();
  const id = readString(formData, 'id');
  if (!isUuid(id)) return;
  const supabase = await createClient();
  const { error } = await supabase.from('workout_templates').delete().eq('id', id);
  if (error) throw new Error(userMessage(error, 'Could not delete the template.'));
  revalidatePath('/coach/templates');
  revalidatePath('/coach/workouts');
}

export type DuplicateTemplateResult = { ok: true; id: string } | { ok: false; error: string };

// A copy of a template, named "(copy)". The card opens it for editing. A problem comes back as words for the card, not as
// a thrown error, which would replace the whole page with an error screen.
export async function duplicateWorkoutTemplate(id: string): Promise<DuplicateTemplateResult> {
  const viewer = await requireCoach();
  if (!isUuid(id)) return { ok: false, error: 'That program could not be found. Refresh the page.' };
  const supabase = await createClient();
  const loaded = await loadTemplateDraft(supabase, id).catch(() => undefined);
  if (loaded === undefined) return { ok: false, error: 'Could not open the program to copy it. Try again.' };
  if (loaded === null) return { ok: false, error: 'That program could not be found. Refresh the page.' };

  const copy: TemplateDraft = {
    ...loaded.draft,
    name: `${loaded.draft.name} (copy)`.slice(0, 80),
    days: loaded.draft.days.map((day) => ({ ...day, key: `copy-${day.key}` })),
  };
  const checked = validateTemplate(copy);
  if (!checked.ok) return { ok: false, error: copyBlockedMessage(copy, checked.errors) };
  const { data, error } = await supabase.rpc('save_workout_template', {
    p_account_id: viewer.accountId,
    p_template_id: null,
    p_name: checked.value.name,
    p_notes: checked.value.notes ?? '',
    p_days: checked.value.days,
  });
  if (error) return { ok: false, error: userMessage(error, 'Could not copy the program. Try again.') };
  revalidatePath('/coach/templates');
  revalidatePath('/coach/workouts');
  return { ok: true, id: data as string };
}

export type AssignTemplateState = FormState;

// Gives a template to a client: each workout day on its chosen weekday, for the number of weeks asked. The copy is made
// in the database, so later edits to the template do not change it.
export async function assignWorkoutTemplate(_state: AssignTemplateState, formData: FormData): Promise<AssignTemplateState> {
  await requireCoach();
  const clientId = readString(formData, 'clientId');
  const templateId = readString(formData, 'templateId');
  const startDate = readString(formData, 'startDate');
  const weeksText = readString(formData, 'weeks');
  const values: Record<string, string> = { clientId, templateId, startDate, weeks: weeksText };

  const fieldErrors: Record<string, string> = {};
  if (!isUuid(clientId)) fieldErrors.clientId = 'Choose a client.';
  if (!isUuid(templateId)) fieldErrors.templateId = 'Choose a template.';
  if (!isIsoDate(startDate)) fieldErrors.startDate = 'Enter a start date.';
  const weeks = Number(weeksText);
  if (!Number.isInteger(weeks) || weeks < 1 || weeks > 12) fieldErrors.weeks = 'Choose from 1 to 12 weeks.';

  const weekdays: Record<string, number> = {};
  for (const [key, value] of formData.entries()) {
    if (!key.startsWith('weekday-') || typeof value !== 'string' || value === '') continue;
    const index = Number(value);
    if (!Number.isInteger(index) || index < 0 || index > 6) {
      fieldErrors[key] = 'Choose a weekday.';
      continue;
    }
    weekdays[key.slice('weekday-'.length)] = index;
  }
  if (Object.keys(weekdays).length === 0) fieldErrors.weekdays = 'Choose a weekday for at least one workout day.';
  if (Object.keys(fieldErrors).length > 0) return { fieldErrors, values };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('assign_workout_template', {
    p_client_id: clientId,
    p_template_id: templateId,
    p_start: startDate,
    p_weeks: weeks,
    p_weekdays: weekdays,
  });
  if (error) return { error: userMessage(error, 'Could not assign the template. Try again.'), values };

  revalidatePath(`/coach/clients/${clientId}`);
  revalidatePath('/coach/templates');
  revalidatePath('/coach/workouts');
  const count = Number(data ?? 0);
  return { message: `Assigned: ${count} ${count === 1 ? 'workout' : 'workouts'} on the calendar.`, values };
}

export type LibrarySearch = { query: string; type: string; muscle: string; offset: number };

// The library, one page at a time, for the builder's panel.
export async function searchExerciseLibrary(input: LibrarySearch): Promise<{ rows: LibraryExercise[]; total: number }> {
  await requireCoach();
  const supabase = await createClient();
  return loadLibraryPage(supabase, {
    query: input.query.slice(0, 80),
    type: input.type,
    muscle: input.muscle,
    offset: Math.max(0, Math.floor(input.offset)),
  });
}

export type CreateExerciseResult = { ok: true; exercise: LibraryExercise } | { ok: false; error?: string; errors?: Record<string, string> };

export type VideoUploadStart = { ok: true; path: string; url: string } | { ok: false; error: string };

// Starts the upload of one clip for the library. The bytes then go from the browser straight to the bucket, to the path given.
export async function startExerciseVideoUpload(file: { type: string; size: number }): Promise<VideoUploadStart> {
  const viewer = await requireCoach();
  const problem = exerciseVideoProblem(file);
  if (problem) return { ok: false, error: problem };
  const path = exerciseVideoPath(viewer.accountId, randomUUID(), file.type);
  if (!path) return { ok: false, error: 'Use an MP4, MOV or WebM video.' };
  const supabase = await createClient();
  const { data, error } = await supabase.storage.from(EXERCISE_VIDEO_BUCKET).createSignedUploadUrl(path);
  if (error || !data) return { ok: false, error: 'The upload could not be started. Try again.' };
  return { ok: true, path, url: data.signedUrl };
}

// Removes a clip that was uploaded but never saved to the library. Only this account's own clip paths are touched.
export async function discardExerciseVideo(path: string): Promise<void> {
  const viewer = await requireCoach();
  if (!isExerciseVideoPath(path, viewer.accountId)) return;
  const supabase = await createClient();
  await supabase.storage.from(EXERCISE_VIDEO_BUCKET).remove([path]);
}

// A new exercise in this account's own library. The clip is either a secure link, or a path from startExerciseVideoUpload.
export async function createLibraryExercise(input: NewExerciseInput & { videoPath?: string }): Promise<CreateExerciseResult> {
  const viewer = await requireCoach();
  const checked = validateNewExercise(input);
  if (!checked.ok) return { ok: false, errors: checked.errors };
  if (!isMuscleGroup(checked.value.muscleGroup)) return { ok: false, errors: { muscleGroup: 'Choose a muscle group.' } };

  const supabase = await createClient();
  let videoUrl = checked.value.videoUrl === '' ? null : checked.value.videoUrl;
  if (input.videoPath) {
    if (videoUrl !== null) return { ok: false, errors: { videoUrl: 'Choose a video file or a link, not both.' } };
    if (!isExerciseVideoPath(input.videoPath, viewer.accountId)) return { ok: false, error: 'That video could not be found. Upload it again.' };
    videoUrl = supabase.storage.from(EXERCISE_VIDEO_BUCKET).getPublicUrl(input.videoPath).data.publicUrl;
  }

  const { data, error } = await supabase
    .from('exercises')
    .insert({
      account_id: viewer.accountId,
      name: checked.value.name,
      type: checked.value.type,
      muscle_group: checked.value.muscleGroup,
      equipment: checked.value.equipment === '' ? null : checked.value.equipment,
      description: checked.value.description === '' ? null : checked.value.description,
      video_url: videoUrl,
      created_by: viewer.userId,
    })
    .select('id, name, muscle_group, type, equipment, description, thumbnail_url, video_url')
    .single();
  if (error) return { ok: false, error: userMessage(error, 'Could not add the exercise. Try again.') };

  revalidatePath('/coach/exercises');
  return { ok: true, exercise: data as LibraryExercise };
}

