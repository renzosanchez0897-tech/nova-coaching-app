'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { isIsoDate } from '@/lib/dates';
import { isUuid, readString } from '@/lib/input';
import type { FormState } from '@/lib/form-state';
import { requireCoach } from '@/lib/session';
import { userMessage } from '@/lib/errors';
import { createClient } from '@/lib/supabase/server';

export async function assignWorkout(_state: FormState, formData: FormData): Promise<FormState> {
  await requireCoach();
  const clientId = readString(formData, 'clientId');
  const workoutId = readString(formData, 'workoutId');
  const date = readString(formData, 'date');
  const values = { workoutId, date };

  const fieldErrors: Record<string, string> = {};
  if (!isUuid(workoutId)) fieldErrors.workoutId = 'Choose a workout.';
  if (!isIsoDate(date)) fieldErrors.date = 'Enter a valid date.';
  if (Object.keys(fieldErrors).length > 0) return { fieldErrors, values };

  const supabase = await createClient();
  const { error } = await supabase.rpc('assign_workout', {
    p_client_id: clientId,
    p_workout_id: workoutId,
    p_assigned_on: date,
  });
  if (error) return { error: userMessage(error, 'Could not assign the workout. Try again.'), values };

  revalidatePath(`/coach/clients/${clientId}`);
  return { message: 'Workout assigned.' };
}

// Removes an assignment. Its logged sets are deleted with it (ON DELETE CASCADE).
export async function removeAssignment(formData: FormData): Promise<void> {
  await requireCoach();
  const clientId = readString(formData, 'clientId');
  const assignmentId = readString(formData, 'assignmentId');

  const supabase = await createClient();
  const { data, error } = await supabase.from('assignments').delete().eq('id', assignmentId).select('id');
  if (error) throw new Error(userMessage(error, 'Could not remove the workout.'));
  if (!data || data.length === 0) throw new Error('That workout could not be found.');

  revalidatePath(`/coach/clients/${clientId}`);
  redirect(`/coach/clients/${clientId}`);
}
