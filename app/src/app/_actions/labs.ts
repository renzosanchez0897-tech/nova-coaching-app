'use server';

import { revalidatePath } from 'next/cache';
import { userMessage } from '@/lib/errors';
import { localIsoDate } from '@/lib/dates';
import type { FormState } from '@/lib/form-state';
import { isUuid, readString } from '@/lib/input';
import { checkLabUpload, labPathOwned, LAB_BUCKET, planLabPath, sniffLab, type LabUploadInput } from '@/lib/lab-uploads';
import { parseLabForm } from '@/lib/labs';
import { checkStored, VIEW_URL_SECONDS } from '@/lib/media/storage';
import { supabaseMediaStorage } from '@/lib/media/supabase';
import { getViewer, requireClient, requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

// ---------------------------------------------------------------------
// Lab results entered by the coach. A result counts only after the coach confirms it.
// ---------------------------------------------------------------------

function refresh(clientId: string | null) {
  revalidatePath('/coach/labs');
  if (clientId) revalidatePath(`/coach/clients/${clientId}/labs`);
}

// Enters one lab result as pending. It counts for nobody until the coach confirms it.
// The client comes from the form, or from the page the coach is on.
export async function addLabResult(_state: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCoach();
  const clientId = readString(formData, 'clientId');
  if (!isUuid(clientId)) return { error: 'Choose the client this result belongs to.', fieldErrors: { clientId: 'Choose a client.' } };

  const parsed = parseLabForm(formData);
  if (!parsed.ok) return { error: 'Check the highlighted fields.', fieldErrors: parsed.fieldErrors, values: parsed.values };

  const supabase = await createClient();
  const { error } = await supabase.from('lab_results').insert({
    account_id: viewer.accountId,
    client_id: clientId,
    marker: parsed.input.marker,
    value: parsed.input.value,
    unit: parsed.input.unit,
    reference_low: parsed.input.referenceLow,
    reference_high: parsed.input.referenceHigh,
    taken_on: parsed.input.takenOn,
    entered_by: viewer.userId,
  });
  if (error) return { error: userMessage(error, 'Could not save the result. Try again.') };

  refresh(clientId);
  return { message: 'Result saved. It is waiting for your confirmation before it counts.' };
}

// Confirms one pending result. The database records the time and the coach.
export async function confirmLabResult(formData: FormData): Promise<void> {
  await requireCoach();
  const id = readString(formData, 'id');
  const clientId = readString(formData, 'clientId');
  if (!isUuid(id)) return;

  const supabase = await createClient();
  const { error } = await supabase.rpc('confirm_lab_result', { p_id: id });
  if (error) throw new Error('lab_confirm_failed');

  refresh(isUuid(clientId) ? clientId : null);
}

// ---------------------------------------------------------------------
// Blood work uploaded by the client. The browser sends the bytes straight to storage with a signed upload URL; then
// recordLabUpload checks what storage holds and writes the row. Every call runs with the signed-in user's session, so
// storage's own rules and the table's rules apply.
// ---------------------------------------------------------------------

const NOT_FOUND = 'That upload could not be found.';

type Failure = { ok: false; message: string };

function fail(message: string): Failure {
  return { ok: false, message };
}

export async function startLabUpload(input: LabUploadInput): Promise<{ ok: true; path: string; url: string } | Failure> {
  const viewer = await requireClient();
  const checked = checkLabUpload(input, localIsoDate());
  if (!checked.ok) return fail(checked.message);

  const path = planLabPath(viewer.accountId, viewer.clientId, checked.value.mime);
  const supabase = await createClient();
  const url = await supabaseMediaStorage(supabase, LAB_BUCKET).createUploadUrl(path);
  if (url === null) return fail('The upload could not be started. Try again.');
  return { ok: true, path, url };
}

export async function recordLabUpload(input: LabUploadInput & { path: string }): Promise<{ ok: true } | Failure> {
  const viewer = await requireClient();
  const checked = checkLabUpload(input, localIsoDate());
  if (!checked.ok) return fail(checked.message);
  if (!labPathOwned(input.path, viewer.accountId, viewer.clientId)) return fail(NOT_FOUND);

  const supabase = await createClient();
  const storage = supabaseMediaStorage(supabase, LAB_BUCKET);
  const stored = await checkStored(storage, input.path, { size: checked.value.size, mime: checked.value.mime });
  if (!stored.ok) {
    await storage.remove([input.path]);
    return fail('The file did not arrive intact. Try again.');
  }
  // The bytes must be the type that was claimed: the file's first bytes decide, not the name or the browser.
  const bytes = await storage.download(input.path).catch(() => null);
  if (bytes === null || sniffLab(bytes) !== checked.value.mime) {
    await storage.remove([input.path]);
    return fail('The file is not a PDF, JPEG or PNG.');
  }

  // A repeat of the same request must not write a second row for the same file.
  const { data: existing } = await supabase.from('client_lab_uploads').select('id').eq('storage_path', input.path).maybeSingle();
  if (existing) return { ok: true };

  const { error } = await supabase.from('client_lab_uploads').insert({
    account_id: viewer.accountId,
    client_id: viewer.clientId,
    uploaded_by: viewer.userId,
    title: checked.value.title,
    taken_on: checked.value.takenOn,
    storage_path: input.path,
    mime_type: checked.value.mime,
    size_bytes: checked.value.size,
  });
  if (error) {
    await storage.remove([input.path]);
    return fail('The upload could not be saved. Nothing was kept.');
  }
  revalidatePath('/app/labs');
  revalidatePath('/coach/labs');
  return { ok: true };
}

// A short-lived link to one upload. Reading it is allowed to the client who sent it and the coach of the account, and
// nobody else: the table and the storage rules both check that.
export async function viewLabUpload(uploadId: string): Promise<{ ok: true; url: string } | Failure> {
  const viewer = await getViewer();
  if (!viewer || viewer.role === 'none') return fail('Sign in first.');
  if (!isUuid(uploadId)) return fail(NOT_FOUND);

  const supabase = await createClient();
  const { data, error } = await supabase.from('client_lab_uploads').select('storage_path').eq('id', uploadId).maybeSingle();
  if (error || !data) return fail(NOT_FOUND);
  try {
    const url = await supabaseMediaStorage(supabase, LAB_BUCKET).createViewUrl(String(data.storage_path), VIEW_URL_SECONDS);
    return { ok: true, url };
  } catch {
    return fail('The file could not be opened. Try again.');
  }
}

// The client removes one of their own uploads. The row goes first; the file goes only once the row is gone.
export async function removeLabUpload(uploadId: string): Promise<{ ok: true } | Failure> {
  await requireClient();
  if (!isUuid(uploadId)) return fail(NOT_FOUND);

  const supabase = await createClient();
  const { data: row, error: readError } = await supabase.from('client_lab_uploads').select('id, storage_path').eq('id', uploadId).maybeSingle();
  if (readError || !row) return fail(NOT_FOUND);

  const { data: removed, error } = await supabase.from('client_lab_uploads').delete().eq('id', uploadId).select('id');
  if (error || !removed || removed.length === 0) return fail('The upload could not be removed. Try again.');

  await supabaseMediaStorage(supabase, LAB_BUCKET).remove([String(row.storage_path)]);
  revalidatePath('/app/labs');
  revalidatePath('/coach/labs');
  return { ok: true };
}
