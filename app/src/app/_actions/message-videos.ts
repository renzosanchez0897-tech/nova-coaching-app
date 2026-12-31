'use server';

import { randomUUID } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { userMessage } from '@/lib/errors';
import { isUuid } from '@/lib/input';
import { validateMessageBody } from '@/lib/messages';
import {
  MESSAGE_VIDEO_ACCOUNT_BYTES,
  MESSAGE_VIDEO_BUCKET,
  baseVideoType,
  isMessageVideoPath,
  messageVideoPath,
  messageVideoProblem,
} from '@/lib/message-video';
import { tidyMessageVideos } from '@/lib/message-video-files';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

// A coach's screen recording, sent to one client in Messages. The file goes from the browser straight to the bucket (it is
// too big for a server action); the server only checks it, gives the upload address and then writes the message.

export type MessageVideoUploadStart = { ok: true; path: string; url: string } | { ok: false; error: string };
export type MessageVideoSent = { ok: true; clientId: string } | { ok: false; error: string };

const FULL = 'Video space is full for now. Each video is removed 14 days after it was sent, so try again later, or download this one.';

// Checks the recording and the client, clears out old videos, and gives the address to upload this one to.
export async function startMessageVideoUpload(input: { clientId: string; type: string; size: number; seconds: number }): Promise<MessageVideoUploadStart> {
  const viewer = await requireCoach();
  if (!isUuid(input.clientId)) return { ok: false, error: 'Choose a client.' };
  const problem = messageVideoProblem(input);
  if (problem) return { ok: false, error: problem };
  const type = baseVideoType(input.type);
  const path = type ? messageVideoPath(viewer.accountId, randomUUID(), type) : null;
  if (!path) return { ok: false, error: 'This browser recorded a kind of video NOVA cannot send. Download it instead.' };

  const supabase = await createClient();
  const { data: client, error: clientError } = await supabase.from('clients').select('id').eq('id', input.clientId).maybeSingle();
  if (clientError || !client) return { ok: false, error: 'That client could not be found.' };

  let storedBytes: number;
  try {
    ({ storedBytes } = await tidyMessageVideos(supabase, viewer.accountId));
  } catch {
    return { ok: false, error: 'The upload could not be started. Try again.' };
  }
  if (storedBytes + input.size > MESSAGE_VIDEO_ACCOUNT_BYTES) return { ok: false, error: FULL };

  const { data, error } = await supabase.storage.from(MESSAGE_VIDEO_BUCKET).createSignedUploadUrl(path);
  if (error || !data) return { ok: false, error: 'The upload could not be started. Try again.' };
  return { ok: true, path, url: data.signedUrl };
}

// Writes the message for an uploaded video. The database checks the file is there, in this account, and not sent before.
export async function sendMessageVideo(input: { clientId: string; path: string; seconds: number; body: string }): Promise<MessageVideoSent> {
  const viewer = await requireCoach();
  if (!isUuid(input.clientId)) return { ok: false, error: 'Choose a client.' };
  if (!isMessageVideoPath(input.path, viewer.accountId)) return { ok: false, error: 'That video could not be found. Send it again.' };
  const body = input.body.trim();
  if (body !== '') {
    const problem = validateMessageBody(body);
    if (problem) return { ok: false, error: problem };
  }

  const supabase = await createClient();
  const { data: conversationId, error: openError } = await supabase.rpc('ensure_conversation', { p_client_id: input.clientId });
  if (openError || !conversationId) return { ok: false, error: userMessage(openError, 'Could not open the thread. Try again.') };
  const { error } = await supabase.rpc('send_video_message', {
    p_conversation_id: conversationId,
    p_video_path: input.path,
    p_seconds: Math.round(input.seconds),
    p_body: body === '' ? null : body,
  });
  if (error) return { ok: false, error: userMessage(error, 'Could not send the video. Try again.') };

  revalidatePath('/app/messages');
  revalidatePath('/coach', 'layout');
  return { ok: true, clientId: input.clientId };
}

// Removes an upload whose message was never written (the send failed). A video already sent stays.
export async function discardMessageVideo(path: string): Promise<void> {
  const viewer = await requireCoach();
  if (!isMessageVideoPath(path, viewer.accountId)) return;
  const supabase = await createClient();
  const { data } = await supabase.from('messages').select('id').eq('video_path', path).maybeSingle();
  if (data) return;
  await supabase.storage.from(MESSAGE_VIDEO_BUCKET).remove([path]);
}
