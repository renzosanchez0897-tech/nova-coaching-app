'use server';

import { revalidatePath } from 'next/cache';
import { userMessage } from '@/lib/errors';
import type { FormState } from '@/lib/form-state';
import { isUuid, parseWhole, readString } from '@/lib/input';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

const TITLE_MAX = 80;
const MIN_MINUTES = 5;
const MAX_MINUTES = 480;

function refresh(clientId: string) {
  revalidatePath(`/coach/clients/${clientId}/sessions`);
  revalidatePath('/coach/calendar');
}

// Books one session with a client of the coach's account. The row policy checks the coach.
// The browser sends the start as an ISO time, so the session is stored at the moment the coach picked.
export async function addCoachingSession(_state: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCoach();
  const clientId = readString(formData, 'clientId');
  if (!isUuid(clientId)) return { error: 'That client could not be found.' };

  const values = {
    title: readString(formData, 'title'),
    startsAt: readString(formData, 'startsAt'),
    durationMinutes: readString(formData, 'durationMinutes'),
  };

  const fieldErrors: Record<string, string> = {};
  if (values.title === '' || values.title.length > TITLE_MAX) fieldErrors.title = `Enter a title, up to ${TITLE_MAX} characters.`;
  const startsAt = new Date(values.startsAt);
  if (values.startsAt === '' || Number.isNaN(startsAt.getTime())) fieldErrors.startsAt = 'Enter a date and time.';
  const minutes = parseWhole(values.durationMinutes);
  if (minutes === null || minutes < MIN_MINUTES || minutes > MAX_MINUTES) {
    fieldErrors.durationMinutes = `Enter minutes, ${MIN_MINUTES} to ${MAX_MINUTES}.`;
  }
  if (Object.keys(fieldErrors).length > 0) return { error: 'Check the highlighted fields.', fieldErrors, values };

  const supabase = await createClient();
  const { error } = await supabase.from('coaching_sessions').insert({
    account_id: viewer.accountId,
    client_id: clientId,
    title: values.title,
    starts_at: startsAt.toISOString(),
    duration_minutes: minutes,
    created_by: viewer.userId,
  });
  if (error) return { error: userMessage(error, 'Could not add the session. Try again.'), values };

  refresh(clientId);
  return { message: 'Session added.' };
}

// Marks a session done or cancelled. Nothing else about a session is changed here.
export async function setCoachingSessionStatus(formData: FormData): Promise<void> {
  await requireCoach();
  const id = readString(formData, 'id');
  const clientId = readString(formData, 'clientId');
  const status = readString(formData, 'status');
  if (!isUuid(id) || !isUuid(clientId) || (status !== 'done' && status !== 'cancelled')) return;

  const supabase = await createClient();
  const { error } = await supabase.from('coaching_sessions').update({ status }).eq('id', id);
  if (error) throw new Error('session_update_failed');

  refresh(clientId);
}
