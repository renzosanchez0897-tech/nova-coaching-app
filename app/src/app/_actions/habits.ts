'use server';

import { revalidatePath } from 'next/cache';
import { isIsoDate } from '@/lib/dates';
import { userMessage } from '@/lib/errors';
import type { FormState } from '@/lib/form-state';
import { isUuid, readString } from '@/lib/input';
import {
  HABIT_DESCRIPTION_MAX,
  validateEndDate,
  validateName,
  validateOptional,
  validateSchedule,
} from '@/lib/library-items';
import { requireClient, requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

// A coach adds a habit to the account's library. The unique index refuses a second copy of the same name.
export async function createHabit(_state: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCoach();
  const rawName = readString(formData, 'name');
  const rawDescription = readString(formData, 'description');
  const values = { name: rawName, description: rawDescription };

  const name = validateName(rawName);
  const description = validateOptional(rawDescription, HABIT_DESCRIPTION_MAX, 'Description');
  const fieldErrors: Record<string, string> = {};
  if (!name.ok) fieldErrors.name = name.error;
  if (!description.ok) fieldErrors.description = description.error;
  if (!name.ok || !description.ok) return { fieldErrors, values };

  const supabase = await createClient();
  const { error } = await supabase.from('habits').insert({
    account_id: viewer.accountId,
    name: name.value,
    description: description.value,
    created_by: viewer.userId,
  });
  if (error) return { error: userMessage(error, 'Could not add the habit. Try again.'), values };

  revalidatePath('/coach/habits');
  return { message: `${name.value} is in your library.` };
}

// A coach gives a client a habit from the library, with the dates. The database checks the account of both rows.
export async function assignHabit(_state: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCoach();
  const clientId = readString(formData, 'clientId');
  const rawHabit = readString(formData, 'habitId');
  const rawStart = readString(formData, 'startsOn');
  const rawEnd = readString(formData, 'endsOn');
  const values = { habitId: rawHabit, startsOn: rawStart, endsOn: rawEnd };
  if (!isUuid(clientId)) return { error: 'That client could not be found.', values };

  const schedule = validateSchedule(rawStart, rawEnd);
  const fieldErrors: Record<string, string> = {};
  if (!isUuid(rawHabit)) fieldErrors.habitId = 'Choose a habit.';
  if (!schedule.ok) fieldErrors[isIsoDate(rawStart) ? 'endsOn' : 'startsOn'] = schedule.error;
  if (Object.keys(fieldErrors).length > 0 || !schedule.ok) return { fieldErrors, values };

  const supabase = await createClient();
  const { error } = await supabase.from('habit_assignments').insert({
    account_id: viewer.accountId,
    client_id: clientId,
    habit_id: rawHabit,
    starts_on: schedule.value.startsOn,
    ends_on: schedule.value.endsOn,
    created_by: viewer.userId,
  });
  if (error) return { error: userMessage(error, 'Could not assign the habit. Try again.'), values };

  revalidatePath(`/coach/clients/${clientId}`);
  revalidatePath('/app/today');
  return { message: 'Habit assigned.' };
}

// A coach sets the end date of a running habit assignment. Same rules as endSupplementAssignment.
export async function endHabitAssignment(_state: FormState, formData: FormData): Promise<FormState> {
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
    .from('habit_assignments')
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

// The client ticks a habit for one day. The database checks consent, the client, the date and the assignment.
export async function logHabit(input: LogTickInput): Promise<LogTickResult> {
  await requireClient();
  if (!isUuid(input.assignmentId) || !isIsoDate(input.logDate)) {
    return { ok: false, error: 'Open the page again from today.' };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc('log_habit', {
    p_assignment_id: input.assignmentId,
    p_log_date: input.logDate,
    p_done: input.value,
  });
  if (error) return { ok: false, error: userMessage(error, 'Could not save. Try again.') };

  revalidatePath('/app/today');
  revalidatePath('/app/daily-log');
  return { ok: true };
}
