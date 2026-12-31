'use server';

import { loadCoachThread, type CoachThread } from '@/lib/coach-thread';
import { isUuid } from '@/lib/input';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

export type CoachChatResult = { ok: true; thread: CoachThread } | { ok: false; message: string };

// Opens one client's side chat for the signed-in coach. The chat panel calls this when it opens, and again after a message
// is sent, edited or deleted, so the panel always shows the stored thread.
export async function openCoachChat(clientId: string): Promise<CoachChatResult> {
  const viewer = await requireCoach();
  if (!isUuid(clientId)) return { ok: false, message: 'That client could not be found.' };

  const supabase = await createClient();
  const thread = await loadCoachThread(supabase, clientId, viewer.userId);
  if (!thread) return { ok: false, message: 'That client could not be found.' };
  return { ok: true, thread };
}
