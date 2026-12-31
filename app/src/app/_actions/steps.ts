'use server';

import { revalidatePath } from 'next/cache';
import { isIsoDate } from '@/lib/dates';
import { userMessage } from '@/lib/errors';
import type { FormState } from '@/lib/form-state';
import { readString } from '@/lib/input';
import { requireClient } from '@/lib/session';
import { validateSteps } from '@/lib/steps';
import { createClient } from '@/lib/supabase/server';

// Saves one day's step total from the client's phone. It replaces the total already saved for that day. The database
// also checks the day is in the allowed window.
export async function saveDailySteps(_state: FormState, formData: FormData): Promise<FormState> {
  await requireClient();
  const date = readString(formData, 'date');
  if (!isIsoDate(date)) return { error: 'Open Today again.' };

  const values = { steps: readString(formData, 'steps') };
  const checked = validateSteps(values.steps);
  if (!checked.ok) return { error: 'Check the highlighted fields.', fieldErrors: { steps: checked.error }, values };

  const supabase = await createClient();
  const { error } = await supabase.rpc('save_daily_steps', { p_date: date, p_steps: checked.value });
  if (error) return { error: userMessage(error, 'Could not save your steps. Try again.'), values };

  revalidatePath('/app/today');
  return { message: 'Saved', values };
}
