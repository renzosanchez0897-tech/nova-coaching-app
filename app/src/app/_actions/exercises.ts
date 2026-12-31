'use server';

import { revalidatePath } from 'next/cache';
import { validateExercise } from '@/lib/exercise';
import { isUuid, readString } from '@/lib/input';
import type { FormState } from '@/lib/form-state';
import { requireCoach } from '@/lib/session';
import { userMessage } from '@/lib/errors';
import { createClient } from '@/lib/supabase/server';

function fieldsOf(formData: FormData) {
  return {
    name: readString(formData, 'name'),
    muscleGroup: readString(formData, 'muscleGroup'),
    equipment: readString(formData, 'equipment'),
    cue: readString(formData, 'cue'),
  };
}

export async function createExercise(_state: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCoach();
  const input = fieldsOf(formData);
  const checked = validateExercise(input);
  if (!checked.ok) return { fieldErrors: checked.errors, values: input };

  const supabase = await createClient();
  const { error } = await supabase.from('exercises').insert({
    account_id: viewer.accountId,
    name: checked.value.name,
    muscle_group: checked.value.muscleGroup,
    equipment: checked.value.equipment,
    cue: checked.value.cue,
    created_by: viewer.userId,
  });
  if (error) {
    return { error: userMessage(error, 'Could not add the exercise. Try again.'), values: input };
  }

  revalidatePath('/coach/exercises');
  return { message: `${checked.value.name} is added to your library.` };
}

export async function updateExercise(exerciseId: string, _state: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCoach();
  const input = fieldsOf(formData);
  const checked = validateExercise(input);
  if (!checked.ok) return { fieldErrors: checked.errors, values: input };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('exercises')
    .update({
      name: checked.value.name,
      muscle_group: checked.value.muscleGroup,
      equipment: checked.value.equipment,
      cue: checked.value.cue,
    })
    .eq('id', exerciseId)
    .eq('account_id', viewer.accountId)
    .select('id');
  if (error) return { error: userMessage(error, 'Could not save. Try again.'), values: input };
  if (!data || data.length === 0) return { error: 'Starter exercises cannot be changed.', values: input };

  revalidatePath('/coach/exercises');
  revalidatePath(`/coach/exercises/${exerciseId}`);
  return { message: 'Exercise saved.', values: input };
}

// Deletes one exercise from this account's library. The database refuses it while a workout, program or client log still uses it.
export async function deleteExercise(_state: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCoach();
  const id = readString(formData, 'id');
  if (!isUuid(id)) return { error: 'That exercise could not be found.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('delete_exercise', { p_account_id: viewer.accountId, p_exercise_id: id });
  if (error) return { error: userMessage(error, 'Could not delete the exercise. Try again.') };

  revalidatePath('/coach/exercises');
  return { message: 'Exercise deleted.' };
}
