'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { isUuid, readString } from '@/lib/input';
import { notificationSignature } from '@/lib/notification-pulse';
import { requireClient } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

// Marks the client's notifications as read. The bell's count is the unread ones that are not dismissed.
export async function markNotificationsRead(): Promise<void> {
  await requireClient();
  const supabase = await createClient();
  const { error } = await supabase.rpc('mark_notifications_read');
  if (error) throw error;
  revalidatePath('/app', 'layout');
}

// Dismisses one notification (by id) or all of them when no id is given.
export async function dismissNotifications(formData: FormData): Promise<void> {
  await requireClient();
  const id = readString(formData, 'id');
  if (id !== '' && !isUuid(id)) throw new Error('invalid_input');
  const supabase = await createClient();
  const { error } = await supabase.rpc('dismiss_notifications', { p_id: id === '' ? null : id });
  if (error) throw error;
  revalidatePath('/app', 'layout');
}

// The pop-up's Open button: the notification is done with and the client goes to their messages.
export async function openMessageNotification(formData: FormData): Promise<void> {
  await requireClient();
  const id = readString(formData, 'id');
  if (isUuid(id)) {
    const supabase = await createClient();
    const { error } = await supabase.rpc('dismiss_notifications', { p_id: id });
    if (error) throw error;
    revalidatePath('/app', 'layout');
  }
  redirect('/app/messages');
}

// The once-a-minute check of the open app: three small counts, instead of rebuilding the whole page. Null when the read
// fails, so the app keeps what it shows and tries again later.
export async function notificationPulse(): Promise<string | null> {
  await requireClient();
  const supabase = await createClient();
  const [unread, messages, note] = await Promise.all([
    supabase.from('notifications').select('id', { count: 'exact', head: true }).is('read_at', null).is('dismissed_at', null),
    supabase
      .from('notifications')
      .select('id', { count: 'exact', head: true })
      .eq('kind', 'coach_message')
      .is('read_at', null)
      .is('dismissed_at', null),
    supabase
      .from('notifications')
      .select('id')
      .eq('kind', 'coach_message')
      .is('read_at', null)
      .is('dismissed_at', null)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  if (unread.error || messages.error || note.error) return null;
  return notificationSignature(unread.count ?? 0, messages.count ?? 0, (note.data as { id: string } | null)?.id ?? null);
}
