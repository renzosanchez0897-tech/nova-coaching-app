'use server';

import { revalidatePath } from 'next/cache';
import { validateCompetition, validateGrade } from '@/lib/competitions';
import { userMessage } from '@/lib/errors';
import type { FormState } from '@/lib/form-state';
import { isUuid, readString } from '@/lib/input';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

// Adds one competition for an athlete of the coach's account. The composite key checks that the athlete belongs to it.
export async function addCompetition(_state: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCoach();
  const clientId = readString(formData, 'clientId');
  if (!isUuid(clientId)) return { error: 'That athlete could not be found.' };

  const values = {
    name: readString(formData, 'name'),
    eventDate: readString(formData, 'eventDate'),
    location: readString(formData, 'location'),
  };
  const checked = validateCompetition(values);
  if (!checked.ok) return { error: 'Check the highlighted fields.', fieldErrors: checked.errors, values };

  const supabase = await createClient();
  const { error } = await supabase.from('competitions').insert({
    account_id: viewer.accountId,
    client_id: clientId,
    name: checked.value.name,
    event_date: checked.value.eventDate,
    location: checked.value.location,
    created_by: viewer.userId,
  });
  if (error) return { error: userMessage(error, 'Could not add the competition. Try again.'), values };

  revalidatePath('/coach/calendar');
  return { message: 'Competition added.' };
}

// Saves the result and grade of one competition. A blank grade clears it. The row policy checks the coach.
export async function saveCompetitionGrade(_state: FormState, formData: FormData): Promise<FormState> {
  await requireCoach();
  const id = readString(formData, 'id');
  if (!isUuid(id)) return { error: 'That competition could not be found.' };

  const values = { result: readString(formData, 'result'), grade: readString(formData, 'grade') };
  const checked = validateGrade(values);
  if (!checked.ok) return { error: 'Check the highlighted fields.', fieldErrors: checked.errors, values };

  const supabase = await createClient();
  const { error } = await supabase
    .from('competitions')
    .update({
      result: checked.value.result,
      grade: checked.value.grade,
      graded_at: checked.value.grade === null ? null : new Date().toISOString(),
    })
    .eq('id', id);
  if (error) return { error: userMessage(error, 'Could not save the grade. Try again.'), values };

  revalidatePath('/coach/calendar');
  return { message: 'Saved.' };
}
