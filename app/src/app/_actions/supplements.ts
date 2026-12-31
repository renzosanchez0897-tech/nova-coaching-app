'use server';

import { revalidatePath } from 'next/cache';
import { userMessage } from '@/lib/errors';
import type { FormState } from '@/lib/form-state';
import { isIsoDate } from '@/lib/dates';
import { isUuid, readString } from '@/lib/input';
import {
  DOSE_MAX,
  SUPPLEMENT_NOTES_MAX,
  TIMING_MAX,
  validateDose,
  validateEndDate,
  validateName,
  validateOptional,
  validateSchedule,
} from '@/lib/library-items';
import { requireClient, requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

// A coach adds a supplement to the account's library. The unique index refuses a second copy of the same name.
export async function createSupplement(_state: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCoach();
  const rawName = readString(formData, 'name');
  const rawDose = readString(formData, 'defaultDose');
  const rawNotes = readString(formData, 'notes');
  const values = { name: rawName, defaultDose: rawDose, notes: rawNotes };

  const name = validateName(rawName);
  const dose = validateOptional(rawDose, DOSE_MAX, 'Default dose');
  const notes = validateOptional(rawNotes, SUPPLEMENT_NOTES_MAX, 'Notes');
  const fieldErrors: Record<string, string> = {};
  if (!name.ok) fieldErrors.name = name.error;
  if (!dose.ok) fieldErrors.defaultDose = dose.error;
  if (!notes.ok) fieldErrors.notes = notes.error;
  if (!name.ok || !dose.ok || !notes.ok) return { fieldErrors, values };

  const supabase = await createClient();
  const { error } = await supabase.from('supplements').insert({
    account_id: viewer.accountId,
    name: name.value,
    default_dose: dose.value,
    notes: notes.value,
    created_by: viewer.userId,
  });
  if (error) return { error: userMessage(error, 'Could not add the supplement. Try again.'), values };

  revalidatePath('/coach/supplements');
  return { message: `${name.value} is in your library.` };
}

// A coach gives a client a supplement from the library, with a dose, an optional timing and the dates.
// The database checks that the client and the supplement belong to the coach's account.
export async function assignSupplement(_state: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCoach();
  const clientId = readString(formData, 'clientId');
  const rawSupplement = readString(formData, 'supplementId');
  const rawDose = readString(formData, 'dose');
  const rawTiming = readString(formData, 'timing');
  const rawStart = readString(formData, 'startsOn');
  const rawEnd = readString(formData, 'endsOn');
  const values = { supplementId: rawSupplement, dose: rawDose, timing: rawTiming, startsOn: rawStart, endsOn: rawEnd };
  if (!isUuid(clientId)) return { error: 'That client could not be found.', values };

  const dose = validateDose(rawDose);
  const timing = validateOptional(rawTiming, TIMING_MAX, 'Timing');
  const schedule = validateSchedule(rawStart, rawEnd);
  const fieldErrors: Record<string, string> = {};
  if (!isUuid(rawSupplement)) fieldErrors.supplementId = 'Choose a supplement.';
  if (!dose.ok) fieldErrors.dose = dose.error;
  if (!timing.ok) fieldErrors.timing = timing.error;
  if (!schedule.ok) fieldErrors[isIsoDate(rawStart) ? 'endsOn' : 'startsOn'] = schedule.error;
  if (Object.keys(fieldErrors).length > 0 || !dose.ok || !timing.ok || !schedule.ok) return { fieldErrors, values };

  const supabase = await createClient();
  const { error } = await supabase.from('supplement_assignments').insert({
    account_id: viewer.accountId,
    client_id: clientId,
    supplement_id: rawSupplement,
    dose: dose.value,
    timing: timing.value,
    starts_on: schedule.value.startsOn,
    ends_on: schedule.value.endsOn,
    created_by: viewer.userId,
  });
  if (error) return { error: userMessage(error, 'Could not assign the supplement. Try again.'), values };

  revalidatePath(`/coach/clients/${clientId}`);
  revalidatePath('/app/today');
  return { message: 'Supplement assigned.' };
}

// A coach sets the end date of a running assignment. The update goes through the coach's RLS update policy, and the
// database refuses an end before the start and any overlap with another assignment for the same item.
export async function endSupplementAssignment(_state: FormState, formData: FormData): Promise<FormState> {
  await requireCoach();
  const clientId = readString(formData, 'clientId');
  const assignmentId = readString(formData, 'assignmentId');
  const startsOn = readString(formData, 'startsOn');
  const rawEnd = readString(formData, 'endsOn');
  const values = { endsOn: rawEnd };
  if (!isUuid(clientId) || !isUuid(assignmentId)) return { error: 'That assignment could not be found.', values };

  const checked = validateEndDate(startsOn, rawEnd);
  if (!checked.ok) return { fieldErrors: { endsOn: checked.error }, values };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('supplement_assignments')
    .update({ ends_on: checked.value })
    .eq('id', assignmentId)
    .eq('client_id', clientId)
    .select('id');
  if (error) return { error: userMessage(error, 'Could not save the end date. Try again.'), values };
  if (!data || data.length === 0) return { error: 'That assignment could not be found.', values };

  revalidatePath(`/coach/clients/${clientId}`);
  revalidatePath('/app/today');
  return { message: 'End date saved.' };
}

export type LogTickInput = { assignmentId: string; logDate: string; value: boolean };
export type LogTickResult = { ok: true } | { ok: false; error: string };

// The client ticks a supplement for one day. The database checks consent, the client, the date and the assignment.
export async function logSupplement(input: LogTickInput): Promise<LogTickResult> {
  await requireClient();
  if (!isUuid(input.assignmentId) || !isIsoDate(input.logDate)) {
    return { ok: false, error: 'Open the page again from today.' };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc('log_supplement', {
    p_assignment_id: input.assignmentId,
    p_log_date: input.logDate,
    p_taken: input.value,
  });
  if (error) return { ok: false, error: userMessage(error, 'Could not save. Try again.') };

  revalidatePath('/app/today');
  revalidatePath('/app/daily-log');
  return { ok: true };
}
