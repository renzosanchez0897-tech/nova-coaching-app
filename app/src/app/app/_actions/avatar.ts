'use server';

import { revalidatePath } from 'next/cache';
import { listAvatarFiles, loadAvatarUrl } from '@/lib/client-avatar';
import { AVATAR_LIMIT_BYTES, AVATAR_TYPES, isOwnAvatarPath, planAvatarPath } from '@/lib/media/avatar';
import { CLIENT_MEDIA_BUCKET } from '@/lib/media/storage';
import { supabaseMediaStorage } from '@/lib/media/supabase';
import { requireClient } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

type Result<T> = ({ ok: true } & T) | { ok: false; message: string };

// The client's profile photo. The browser sends the bytes straight to storage with a signed upload URL, into the
// client's own profile folder; storage's own policies keep every client to their own folder.

export async function startAvatarUpload(input: { mime: string; size: number }): Promise<Result<{ path: string; url: string }>> {
  const viewer = await requireClient();
  const planned = planAvatarPath(viewer.accountId, viewer.clientId, input.mime, input.size);
  if (!planned.ok) return { ok: false, message: planned.message };
  const supabase = await createClient();
  const url = await supabaseMediaStorage(supabase, CLIENT_MEDIA_BUCKET).createUploadUrl(planned.value);
  if (url === null) return { ok: false, message: 'The upload could not be started. Try again.' };
  return { ok: true, path: planned.value, url };
}

// After the upload: checks the file storage holds, makes it the photo, and removes the older ones.
export async function finishAvatarUpload(input: { path: string }): Promise<Result<{ url: string }>> {
  const viewer = await requireClient();
  if (!isOwnAvatarPath(input.path, viewer.accountId, viewer.clientId)) return { ok: false, message: 'That photo could not be found.' };
  const supabase = await createClient();
  const storage = supabaseMediaStorage(supabase, CLIENT_MEDIA_BUCKET);
  const stored = await storage.info(input.path);
  const typeOk = stored !== null && (AVATAR_TYPES as readonly string[]).includes(stored.contentType ?? '');
  if (!stored || !typeOk || stored.size < 1 || stored.size > AVATAR_LIMIT_BYTES) {
    if (stored) await storage.remove([input.path]);
    return { ok: false, message: 'That photo could not be saved. Try another one.' };
  }
  const older = (await listAvatarFiles(supabase, viewer.accountId, viewer.clientId)).filter((path) => path !== input.path);
  await storage.remove(older);
  const url = await loadAvatarUrl(supabase, viewer.accountId, viewer.clientId);
  revalidatePath('/app', 'layout');
  return url ? { ok: true, url } : { ok: false, message: 'The photo was saved but could not be shown. Reload the page.' };
}

export async function removeAvatar(): Promise<Result<object>> {
  const viewer = await requireClient();
  const supabase = await createClient();
  const files = await listAvatarFiles(supabase, viewer.accountId, viewer.clientId);
  await supabaseMediaStorage(supabase, CLIENT_MEDIA_BUCKET).remove(files);
  revalidatePath('/app', 'layout');
  return { ok: true };
}
