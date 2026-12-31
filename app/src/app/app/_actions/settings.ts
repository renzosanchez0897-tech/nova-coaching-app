'use server';

import { revalidatePath } from 'next/cache';
import { BODY_UNITS, DISTANCE_UNITS, TEMPERATURE_UNITS, isReminderValue } from '@/lib/client-settings';
import { userMessage } from '@/lib/errors';
import type { FormState } from '@/lib/form-state';
import { readString } from '@/lib/input';
import { birthDateProblem } from '@/lib/age';
import { WEIGHT_UNITS } from '@/lib/constants';
import { getSignedInClaims, requireClient } from '@/lib/session';
import { passwordChangeErrors } from '@/lib/password';
import { createClient } from '@/lib/supabase/server';

function oneOf(value: string, allowed: readonly string[]): boolean {
  return allowed.includes(value);
}

// Units, the league opt-out and the reminder. The database stores them; nothing stored in kg, cm, °C or km changes.
export async function savePreferences(_state: FormState, formData: FormData): Promise<FormState> {
  await requireClient();
  const values = {
    weightUnit: readString(formData, 'weightUnit'),
    bodyUnit: readString(formData, 'bodyUnit'),
    temperatureUnit: readString(formData, 'temperatureUnit'),
    distanceUnit: readString(formData, 'distanceUnit'),
    workoutWeightUnit: readString(formData, 'workoutWeightUnit'),
    dailyLogReminder: readString(formData, 'dailyLogReminder'),
    leagueOptOut: formData.get('leagueOptOut') === 'on' ? 'on' : '',
  };

  const fieldErrors: Record<string, string> = {};
  if (!oneOf(values.weightUnit, WEIGHT_UNITS)) fieldErrors.weightUnit = 'Choose kg or lb.';
  if (!oneOf(values.bodyUnit, BODY_UNITS)) fieldErrors.bodyUnit = 'Choose cm or in.';
  if (!oneOf(values.temperatureUnit, TEMPERATURE_UNITS)) fieldErrors.temperatureUnit = 'Choose °C or °F.';
  if (!oneOf(values.distanceUnit, DISTANCE_UNITS)) fieldErrors.distanceUnit = 'Choose km or mi.';
  if (!oneOf(values.workoutWeightUnit, WEIGHT_UNITS)) fieldErrors.workoutWeightUnit = 'Choose kg or lb.';
  if (!isReminderValue(values.dailyLogReminder)) fieldErrors.dailyLogReminder = 'Choose a time on a 15-minute slot.';
  if (Object.keys(fieldErrors).length > 0) return { error: 'Check the highlighted fields.', fieldErrors, values };

  const supabase = await createClient();
  const { error } = await supabase.rpc('save_client_preferences', {
    p_weight_unit: values.weightUnit,
    p_body_unit: values.bodyUnit,
    p_temperature_unit: values.temperatureUnit,
    p_distance_unit: values.distanceUnit,
    p_workout_weight_unit: values.workoutWeightUnit,
    // The to-do list was removed, so its count is no longer a choice. The column stays, always on.
    p_show_todo_count: true,
    p_league_opt_out: values.leagueOptOut === 'on',
    p_daily_log_reminder: values.dailyLogReminder,
  });
  if (error) return { error: userMessage(error, 'Could not save your settings. Try again.'), values };

  revalidatePath('/app/settings');
  return { message: 'Saved.', values };
}

// Name, phone, gender and birth date. The name is saved as typed (trimmed); a birth date for a minor is refused with a clear message.
export async function saveProfile(_state: FormState, formData: FormData): Promise<FormState> {
  await requireClient();
  const values = {
    name: readString(formData, 'name'),
    phone: readString(formData, 'phone'),
    gender: readString(formData, 'gender'),
    birthDate: readString(formData, 'birthDate'),
  };

  const fieldErrors: Record<string, string> = {};
  if (values.name === '' || values.name.length > 80) fieldErrors.name = 'Enter your name, up to 80 characters.';
  if (values.phone !== '' && (values.phone.length < 3 || values.phone.length > 30)) fieldErrors.phone = 'Enter a phone number, 3 to 30 characters.';
  if (values.gender.length > 40) fieldErrors.gender = 'Keep it to 40 characters.';
  if (values.birthDate !== '') {
    const problem = birthDateProblem(values.birthDate, new Date().toISOString().slice(0, 10));
    if (problem === 'invalid' || problem === 'future') fieldErrors.birthDate = 'Enter a date of birth in the past.';
    if (problem === 'under_minimum') fieldErrors.birthDate = 'Clients under 18 need guardian consent first. Ask your coach.';
  }
  if (Object.keys(fieldErrors).length > 0) return { error: 'Check the highlighted fields.', fieldErrors, values };

  const supabase = await createClient();
  const { error } = await supabase.rpc('save_client_profile', {
    p_name: values.name,
    p_phone: values.phone,
    p_gender: values.gender,
    p_birth_date: values.birthDate === '' ? null : values.birthDate,
  });
  if (error) return { error: userMessage(error, 'Could not save your profile. Try again.'), values };
  // The greeting reads the name from the account's own sign-in details, so the saved name goes there too.
  await supabase.auth.updateUser({ data: { display_name: values.name } });

  revalidatePath('/app/settings');
  revalidatePath('/app');
  return { message: 'Saved.', values };
}

// The client changes their own password. The current one is checked first (a sign-in with it), so a phone left signed in
// cannot be used to take over the account. After the change, the other devices signed in to this account are signed out
// (within an hour, when their current sign-in runs out); this one stays signed in. Passwords are never sent back to the form.
export async function changePassword(_state: FormState, formData: FormData): Promise<FormState> {
  await requireClient();
  const current = typeof formData.get('currentPassword') === 'string' ? String(formData.get('currentPassword')) : '';
  const next = typeof formData.get('newPassword') === 'string' ? String(formData.get('newPassword')) : '';
  const confirm = typeof formData.get('confirmPassword') === 'string' ? String(formData.get('confirmPassword')) : '';

  const fieldErrors = passwordChangeErrors({ current, next, confirm });
  if (Object.keys(fieldErrors).length > 0) return { error: 'Check the highlighted fields.', fieldErrors };

  const signedIn = await getSignedInClaims();
  if (!signedIn?.email) return { error: 'Your account has no email address to check the password with. Ask your coach for help.' };

  const supabase = await createClient();
  const { error: checkError } = await supabase.auth.signInWithPassword({ email: signedIn.email, password: current });
  if (checkError) {
    if (checkError.status === 429) return { error: 'Too many tries. Wait a few minutes, then try again.' };
    return { error: 'Check the highlighted fields.', fieldErrors: { currentPassword: 'Your current password is not right.' } };
  }

  const { error: updateError } = await supabase.auth.updateUser({ password: next });
  if (updateError) {
    if (updateError.code === 'same_password') {
      return { error: 'Check the highlighted fields.', fieldErrors: { newPassword: 'Choose a password different from your current one.' } };
    }
    if (updateError.code === 'weak_password') {
      return { error: 'Check the highlighted fields.', fieldErrors: { newPassword: 'This password is too easy to guess. Choose a longer or less common one.' } };
    }
    return { error: userMessage(updateError, 'Could not change your password. Try again.') };
  }

  // Best effort: a failure here leaves the other devices signed in, but the password is already changed.
  await supabase.auth.signOut({ scope: 'others' });
  // The other devices keep their current sign-in until it runs out (an hour at most), then must sign in with the new password.
  return { message: 'Your password is changed. Use the new one the next time you sign in. Other devices are signed out within an hour.' };
}
