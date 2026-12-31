'use server';

import { revalidatePath } from 'next/cache';
import { isCardioIntensity, isCardioKind, parseMinutes } from '@/lib/cardio';
import { isIsoDate } from '@/lib/dates';
import { userMessage } from '@/lib/errors';
import type { FormState } from '@/lib/form-state';
import { isUuid, readString } from '@/lib/input';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

const NOTES_LIMIT = 1000;

// Assigns one cardio session to a client of the coach's account. The row policy checks the coach.
export async function addCardioSession(_state: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCoach();
  const clientId = readString(formData, 'clientId');
  if (!isUuid(clientId)) return { error: 'That client could not be found.' };

  const values = {
    name: readString(formData, 'name'),
    kind: readString(formData, 'kind'),
    durationMinutes: readString(formData, 'durationMinutes'),
    intensity: readString(formData, 'intensity'),
    notes: readString(formData, 'notes'),
    assignedOn: readString(formData, 'assignedOn'),
  };

  const fieldErrors: Record<string, string> = {};
  if (values.name === '' || values.name.length > 80) fieldErrors.name = 'Enter a name, up to 80 characters.';
  if (!isCardioKind(values.kind)) fieldErrors.kind = 'Choose the kind of session.';
  const minutes = parseMinutes(values.durationMinutes);
  if (minutes === null) fieldErrors.durationMinutes = 'Enter minutes, 1 to 600.';
  if (values.intensity !== '' && !isCardioIntensity(values.intensity)) fieldErrors.intensity = 'Choose easy, moderate or hard.';
  if (values.notes.length > NOTES_LIMIT) fieldErrors.notes = `Keep the notes to ${NOTES_LIMIT} characters.`;
  if (!isIsoDate(values.assignedOn)) fieldErrors.assignedOn = 'Enter a valid date.';
  if (Object.keys(fieldErrors).length > 0) return { error: 'Check the highlighted fields.', fieldErrors, values };

  const supabase = await createClient();
  const { error } = await supabase.from('cardio_sessions').insert({
    account_id: viewer.accountId,
    client_id: clientId,
    name: values.name,
    kind: values.kind,
    duration_minutes: minutes,
    intensity: values.intensity === '' ? null : values.intensity,
    notes: values.notes === '' ? null : values.notes,
    assigned_on: values.assignedOn,
    created_by: viewer.userId,
  });
  if (error) return { error: userMessage(error, 'Could not add the cardio session. Try again.'), values };

  revalidatePath(`/coach/clients/${clientId}`);
  return { message: 'Cardio added. The client sees it on Today.' };
}

// Removes one cardio session. The coach's row policy decides whether it is theirs to remove.
export async function removeCardioSession(formData: FormData): Promise<void> {
  await requireCoach();
  const clientId = readString(formData, 'clientId');
  const id = readString(formData, 'id');
  if (!isUuid(clientId) || !isUuid(id)) return;
  const supabase = await createClient();
  const { error } = await supabase.from('cardio_sessions').delete().eq('id', id);
  if (error) throw error;
  revalidatePath(`/coach/clients/${clientId}`);
}
