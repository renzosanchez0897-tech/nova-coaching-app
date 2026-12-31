'use server';

import { revalidatePath } from 'next/cache';
import { validateWorkout, type WorkoutRowInput } from '@/lib/workout';
import { isUuid, readString } from '@/lib/input';
import { requireCoach } from '@/lib/session';
import { userMessage } from '@/lib/errors';
import { createClient } from '@/lib/supabase/server';

export type SaveWorkoutInput = {
  workoutId: string | null;
  name: string;
  notes: string;
  rows: WorkoutRowInput[];
};

export type SaveWorkoutResult =
  | { ok: true; id: string }
  | {
      ok: false;
      error?: string;
      nameError?: string;
      notesError?: string;
      formError?: string;
      rowErrors?: Record<number, string>;
    };

// Saves a workout and its rows in one database call. Validates again here, because the browser check can be bypassed.
export async function saveWorkout(input: SaveWorkoutInput): Promise<SaveWorkoutResult> {
  const viewer = await requireCoach();
  const checked = validateWorkout(input);
  if (!checked.ok) {
    return {
      ok: false,
      nameError: checked.nameError,
      notesError: checked.notesError,
      formError: checked.formError,
      rowErrors: checked.rowErrors,
    };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('save_workout', {
    p_account_id: viewer.accountId,
    p_workout_id: input.workoutId,
    p_name: checked.value.name,
    p_notes: checked.value.notes ?? '',
    p_rows: checked.value.rows.map((row) => ({
      exercise_id: row.exerciseId,
      sets: row.sets,
      reps: row.reps,
      rest_seconds: row.restSeconds,
    })),
  });
  if (error) return { ok: false, error: userMessage(error, 'Could not save the workout. Try again.') };

  revalidatePath('/coach/workouts');
  return { ok: true, id: data as string };
}

// Deletes a single workout and its exercise rows. Workouts already given to clients are copies, so they are not changed.
export async function deleteWorkout(formData: FormData): Promise<void> {
  const viewer = await requireCoach();
  const id = readString(formData, 'id');
  if (!isUuid(id)) return;

  const supabase = await createClient();
  const { error } = await supabase.rpc('delete_workout', { p_account_id: viewer.accountId, p_workout_id: id });
  if (error) throw new Error(userMessage(error, 'Could not delete the workout. Try again.'));

  revalidatePath('/coach/workouts');
}
