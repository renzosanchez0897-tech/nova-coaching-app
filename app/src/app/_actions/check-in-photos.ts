'use server';

import { canUseImport, OWNER_ONLY_MESSAGE } from '@/lib/import/access';
import { sniffPhoto } from '@/lib/import/values';
import { isUuid } from '@/lib/input';
import { localPhotoProblem, ownedPhotoPath } from '@/lib/media/check-in-photos';
import { checkStored, CLIENT_MEDIA_BUCKET, planPhotoPath } from '@/lib/media/storage';
import { supabaseMediaStorage } from '@/lib/media/supabase';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

// Photos for imported check-ins, from the client page. Owner only, as for the import. The browser sends the bytes
// straight to storage with a signed upload URL; then recordPhoto checks what storage holds and writes the row.
// The bytes are checked again on the server, from the stored object, and never from the browser's word.

const NOT_FOUND = 'That check-in could not be found.';

type Session = Awaited<ReturnType<typeof createClient>>;

// The owner's check, then the check-in's account and client, read through the owner's session. Null when the id is not
// an imported check-in of this account.
async function ownedCheckIn(submissionId: string): Promise<{ accountId: string; clientId: string; supabase: Session } | { message: string }> {
  const viewer = await requireCoach();
  const access = canUseImport({ role: 'coach', isOwner: viewer.isOwner });
  if (!access.ok) return { message: OWNER_ONLY_MESSAGE };
  if (!isUuid(submissionId)) return { message: NOT_FOUND };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('imported_submissions')
    .select('account_id, client_id, kind')
    .eq('id', submissionId)
    .maybeSingle();
  if (error || !data || data.kind !== 'check_in' || String(data.account_id) !== viewer.accountId) return { message: NOT_FOUND };
  return { accountId: String(data.account_id), clientId: String(data.client_id), supabase };
}

export async function startPhotoUpload(input: {
  submissionId: string;
  mime: string;
  size: number;
}): Promise<{ ok: true; path: string; url: string } | { ok: false; message: string }> {
  const checkIn = await ownedCheckIn(input.submissionId);
  if ('message' in checkIn) return { ok: false, message: checkIn.message };
  const problem = localPhotoProblem({ size: input.size, type: input.mime });
  if (problem) return { ok: false, message: problem };
  const planned = planPhotoPath(checkIn.accountId, checkIn.clientId, input.mime, input.size);
  if (!planned.ok) return { ok: false, message: planned.message };
  const url = await supabaseMediaStorage(checkIn.supabase, CLIENT_MEDIA_BUCKET).createUploadUrl(planned.value);
  if (url === null) return { ok: false, message: 'The upload could not be started. Try again.' };
  return { ok: true, path: planned.value, url };
}

export async function recordPhoto(input: {
  submissionId: string;
  path: string;
  mime: string;
  size: number;
}): Promise<{ ok: true } | { ok: false; message: string }> {
  const checkIn = await ownedCheckIn(input.submissionId);
  if ('message' in checkIn) return { ok: false, message: checkIn.message };
  if (!ownedPhotoPath(input.path, checkIn.accountId, checkIn.clientId)) return { ok: false, message: 'That upload could not be found.' };
  const problem = localPhotoProblem({ size: input.size, type: input.mime });
  if (problem) return { ok: false, message: problem };

  const storage = supabaseMediaStorage(checkIn.supabase, CLIENT_MEDIA_BUCKET);
  const stored = await checkStored(storage, input.path, { size: input.size, mime: input.mime });
  if (!stored.ok) {
    await storage.remove([input.path]);
    return { ok: false, message: 'The photo did not arrive intact. Try again.' };
  }
  // The bytes themselves must be the type that was claimed: the same signature check the importer makes.
  const bytes = await storage.download(input.path).catch(() => null);
  if (bytes === null || sniffPhoto(bytes) !== input.mime) {
    await storage.remove([input.path]);
    return { ok: false, message: 'The file is not a jpeg, png or webp image.' };
  }

  // A repeat of the same request must not write a second row for the same object.
  const { data: existing } = await checkIn.supabase.from('check_in_media').select('id').eq('storage_path', input.path).maybeSingle();
  if (existing) return { ok: true };

  const { error } = await checkIn.supabase.from('check_in_media').insert({
    account_id: checkIn.accountId,
    client_id: checkIn.clientId,
    submission_id: input.submissionId,
    kind: 'photo',
    storage_path: input.path,
    mime_type: input.mime,
    size_bytes: input.size,
  });
  if (error) {
    await storage.remove([input.path]);
    return { ok: false, message: 'The photo could not be saved. Nothing was kept.' };
  }
  return { ok: true };
}
