'use server';

import { isUuid } from '@/lib/input';
import { localMediaProblem, ownedPhotoPath, type MediaKind } from '@/lib/media/check-in-photos';
import { CLIENT_MEDIA_BUCKET, planMediaPath, VIEW_URL_SECONDS } from '@/lib/media/storage';
import { supabaseMediaStorage } from '@/lib/media/supabase';
import { requireClient, requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

// Photos and videos for a photo or video question of a form. The client's browser sends the bytes straight to storage
// with a signed upload URL, under the client's own folder. The answer names the uploads, and submitForm checks them before it saves.

// The client's check: the question is a photo or video question on a form assigned to them, right now. Then a signed upload URL.
export async function startFormMediaUpload(input: {
  questionId: string;
  mime: string;
  size: number;
}): Promise<{ ok: true; path: string; url: string } | { ok: false; message: string }> {
  const viewer = await requireClient();
  if (!isUuid(input.questionId)) return { ok: false, message: 'That question could not be found.' };

  const supabase = await createClient();
  const { data: question, error } = await supabase
    .from('form_questions')
    .select('form_id, type')
    .eq('id', input.questionId)
    .maybeSingle();
  if (error || !question || (question.type !== 'photo' && question.type !== 'video')) {
    return { ok: false, message: 'That question could not be found.' };
  }
  const kind: MediaKind = question.type === 'video' ? 'video' : 'photo';
  const problem = localMediaProblem(kind, { size: input.size, type: input.mime });
  if (problem) return { ok: false, message: problem };

  const { data: assignment, error: assignmentError } = await supabase
    .from('form_assignments')
    .select('id')
    .eq('form_id', question.form_id as string)
    .is('ended_at', null)
    .maybeSingle();
  if (assignmentError || !assignment) return { ok: false, message: 'That form is not open to you.' };

  const planned = planMediaPath(viewer.accountId, viewer.clientId, input.mime, input.size);
  if (!planned.ok) return { ok: false, message: planned.message };
  const url = await supabaseMediaStorage(supabase, CLIENT_MEDIA_BUCKET).createUploadUrl(planned.value);
  if (url === null) return { ok: false, message: 'The upload could not be started. Try again.' };
  return { ok: true, path: planned.value, url };
}

// Takes back an upload the client added but has not sent yet. Only their own folder can be touched.
export async function removeFormMedia(input: { path: string }): Promise<{ ok: true } | { ok: false; message: string }> {
  const viewer = await requireClient();
  if (!ownedPhotoPath(input.path, viewer.accountId, viewer.clientId)) return { ok: false, message: 'That file could not be found.' };
  const supabase = await createClient();
  await supabaseMediaStorage(supabase, CLIENT_MEDIA_BUCKET).remove([input.path]);
  return { ok: true };
}

// The client's own view link, for the progress screen. Only a file in the client's own folder gets a link.
export async function getOwnFormMediaViewUrl(input: { path: string }): Promise<{ ok: true; url: string } | { ok: false; message: string }> {
  const viewer = await requireClient();
  if (!ownedPhotoPath(input.path, viewer.accountId, viewer.clientId)) return { ok: false, message: 'That file could not be found.' };
  const supabase = await createClient();
  try {
    const url = await supabaseMediaStorage(supabase, CLIENT_MEDIA_BUCKET).createViewUrl(input.path, VIEW_URL_SECONDS);
    return { ok: true, url };
  } catch {
    return { ok: false, message: 'That file could not be shown.' };
  }
}

// A coach's view link for a photo or video of one of her clients. Storage's own policies decide what she can open.
export async function getFormMediaViewUrl(input: { path: string }): Promise<{ ok: true; url: string } | { ok: false; message: string }> {
  const viewer = await requireCoach();
  if (!input.path.startsWith(`${viewer.accountId}/`) || input.path.includes('..')) {
    return { ok: false, message: 'That file could not be found.' };
  }
  const supabase = await createClient();
  try {
    const url = await supabaseMediaStorage(supabase, CLIENT_MEDIA_BUCKET).createViewUrl(input.path, VIEW_URL_SECONDS);
    return { ok: true, url };
  } catch {
    return { ok: false, message: 'That file could not be shown.' };
  }
}
