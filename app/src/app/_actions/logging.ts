'use server';

import { isUuid } from '@/lib/input';
import { validateRpe, validateSetLog } from '@/lib/set-log';
import { requireClient } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

export type LogSetInput = {
  assignmentExerciseId: string;
  setNumber: number;
  reps: string;
  weight: string;
  done: boolean;
  rpe?: string;
};

export type LogSetResult = { ok: true } | { ok: false; error: string };

// Saves one set. RLS lets a client write only their own sets, and only for a set number the workout has.
export async function logSet(input: LogSetInput): Promise<LogSetResult> {
  await requireClient();
  if (!isUuid(input.assignmentExerciseId)) return { ok: false, error: 'That exercise could not be found.' };

  const supabase = await createClient();
  const { data: exercise, error: readError } = await supabase
    .from('assignment_exercises')
    .select('id, sets, client_id, account_id')
    .eq('id', input.assignmentExerciseId)
    .maybeSingle();
  if (readError) return { ok: false, error: 'Could not save this set. Try again.' };
  if (!exercise) return { ok: false, error: 'That exercise is no longer assigned to you.' };

  const checked = validateSetLog({
    setNumber: input.setNumber,
    sets: exercise.sets,
    reps: input.reps,
    weight: input.weight,
    done: input.done,
  });
  if (!checked.ok) return { ok: false, error: checked.error };

  const rpe = validateRpe(input.rpe);
  if (!rpe.ok) return { ok: false, error: rpe.error };

  const { error } = await supabase.from('set_logs').upsert(
    {
      account_id: exercise.account_id,
      client_id: exercise.client_id,
      assignment_exercise_id: exercise.id,
      set_number: checked.value.setNumber,
      reps_done: checked.value.repsDone,
      weight: checked.value.weight,
      done: checked.value.done,
      rpe: rpe.value,
    },
    { onConflict: 'assignment_exercise_id,set_number' },
  );
  if (error) return { ok: false, error: 'Could not save this set. Try again.' };
  return { ok: true };
}
