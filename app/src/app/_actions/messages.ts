'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { userMessage } from '@/lib/errors';
import type { FormState } from '@/lib/form-state';
import { validateMessageBody } from '@/lib/messages';
import { MESSAGE_VIDEO_BUCKET } from '@/lib/message-video';
import { isUuid, readString } from '@/lib/input';
import { getViewer, type Viewer } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

// A thread is for the signed-in client, or for a coach of the account. Anyone else is sent away.
async function threadViewer(): Promise<Exclude<Viewer, { role: 'none' }>> {
  const viewer = await getViewer();
  if (!viewer) redirect('/sign-in');
  if (viewer.role === 'none') redirect('/');
  return viewer;
}

function refreshThreads(): void {
  revalidatePath('/app/messages');
  revalidatePath('/coach', 'layout');
}

// Sends a message in the thread of one client. A client sends in its own thread. A coach names the client.
export async function sendMessage(_state: FormState, formData: FormData): Promise<FormState> {
  const viewer = await threadViewer();
  const raw = formData.get('body');
  const body = typeof raw === 'string' ? raw : '';
  const values = { body };

  const problem = validateMessageBody(body);
  if (problem) return { fieldErrors: { body: problem }, values };

  let clientId: string;
  if (viewer.role === 'client') {
    clientId = viewer.clientId;
  } else {
    const named = readString(formData, 'clientId');
    if (!isUuid(named)) return { error: 'That client could not be found.', values };
    clientId = named;
  }

  const supabase = await createClient();
  const { data: conversationId, error: openError } = await supabase.rpc('ensure_conversation', { p_client_id: clientId });
  if (openError || !conversationId) {
    return { error: userMessage(openError, 'Could not open the thread. Try again.'), values };
  }
  const { error } = await supabase.rpc('send_message', { p_conversation_id: conversationId, p_body: body.trim() });
  if (error) return { error: userMessage(error, 'Could not send the message. Try again.'), values };

  refreshThreads();
  return { message: 'Sent.' };
}

// Only the sender can edit, and only within 15 minutes of sending. The database checks both.
export async function editMessage(_state: FormState, formData: FormData): Promise<FormState> {
  await threadViewer();
  const messageId = readString(formData, 'messageId');
  const raw = formData.get('body');
  const body = typeof raw === 'string' ? raw : '';
  if (!isUuid(messageId)) return { error: 'That message could not be found.' };
  const problem = validateMessageBody(body);
  if (problem) return { error: problem };

  const supabase = await createClient();
  const { error } = await supabase.rpc('edit_message', { p_message_id: messageId, p_body: body.trim() });
  if (error) return { error: userMessage(error, 'Could not save the change. Try again.') };

  refreshThreads();
  return { message: 'Saved.' };
}

// Only the sender can delete, and only within 15 minutes of sending. The message stays in the thread as deleted.
export async function deleteMessage(_state: FormState, formData: FormData): Promise<FormState> {
  await threadViewer();
  const messageId = readString(formData, 'messageId');
  if (!isUuid(messageId)) return { error: 'That message could not be found.' };

  const supabase = await createClient();
  // A screen recording goes with its message. Only a coach sends one, and only a coach may remove the file.
  const { data: before } = await supabase.from('messages').select('video_path').eq('id', messageId).maybeSingle();
  const videoPath = (before as { video_path: string | null } | null)?.video_path ?? null;
  const { error } = await supabase.rpc('delete_message', { p_message_id: messageId });
  if (error) return { error: userMessage(error, 'Could not delete the message. Try again.') };
  if (videoPath) await supabase.storage.from(MESSAGE_VIDEO_BUCKET).remove([videoPath]);

  refreshThreads();
  return { message: 'Deleted.' };
}
