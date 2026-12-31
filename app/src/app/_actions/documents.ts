'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import {
  DOCUMENT_BUCKET,
  DOCUMENT_MIME,
  documentPath,
  downloadName,
  validateDocumentFile,
  validateDocumentTitle,
} from '@/lib/documents';
import { userMessage } from '@/lib/errors';
import type { FormState } from '@/lib/form-state';
import { isUuid, readString } from '@/lib/input';
import { requireClient, requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

export type DocumentLinkResult = { ok: true; url: string } | { ok: false; error: string };

const SIGNED_LINK_SECONDS = 60;

// A coach uploads a PDF. The file goes to the account folder first, then the row is written. If the row fails, the file is removed.
export async function uploadDocument(_state: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCoach();
  const title = readString(formData, 'title');
  const values = { title };
  const file = formData.get('file');

  const fieldErrors: Record<string, string> = {};
  const titleError = validateDocumentTitle(title);
  if (titleError) fieldErrors.title = titleError;

  if (!(file instanceof File)) {
    fieldErrors.file = 'Choose a PDF file.';
  } else {
    const header = new TextDecoder().decode(new Uint8Array(await file.slice(0, 5).arrayBuffer()));
    const fileError = validateDocumentFile({ name: file.name, type: file.type, size: file.size }, header);
    if (fileError) fieldErrors.file = fileError;
  }
  if (Object.keys(fieldErrors).length > 0) return { fieldErrors, values };
  const upload = file as File;

  const documentId = crypto.randomUUID();
  const path = documentPath(viewer.accountId, documentId);
  const supabase = await createClient();

  const { error: uploadError } = await supabase.storage
    .from(DOCUMENT_BUCKET)
    .upload(path, upload, { contentType: DOCUMENT_MIME, upsert: false });
  if (uploadError) return { error: 'Could not upload the file. Try again.', values };

  const { error: rowError } = await supabase.from('documents').insert({
    id: documentId,
    account_id: viewer.accountId,
    title,
    storage_path: path,
    mime_type: DOCUMENT_MIME,
    size_bytes: upload.size,
    created_by: viewer.userId,
  });
  if (rowError) {
    await supabase.storage.from(DOCUMENT_BUCKET).remove([path]);
    return { error: userMessage(rowError, 'Could not save the document. Try again.'), values };
  }

  revalidatePath('/coach/documents');
  redirect(`/coach/documents/${documentId}`);
}

// A coach sets which clients a document is shared with. Only the changes are sent to the database.
export async function updateDocumentShares(_state: FormState, formData: FormData): Promise<FormState> {
  await requireCoach();
  const documentId = readString(formData, 'documentId');
  if (!isUuid(documentId)) return { error: 'That document could not be found.' };
  const chosen = formData.getAll('clientId').filter((value): value is string => typeof value === 'string' && isUuid(value));

  const supabase = await createClient();
  const { data: current, error: readError } = await supabase
    .from('document_shares')
    .select('client_id')
    .eq('document_id', documentId);
  if (readError) return { error: 'Could not read the sharing. Try again.' };

  const shared = new Set((current ?? []).map((row) => row.client_id as string));
  const wanted = new Set(chosen);
  const toShare = chosen.filter((clientId) => !shared.has(clientId));
  const toUnshare = [...shared].filter((clientId) => !wanted.has(clientId));

  if (toShare.length > 0) {
    const { error } = await supabase.rpc('share_document', { p_document_id: documentId, p_client_ids: toShare });
    if (error) return { error: userMessage(error, 'Could not share the document. Try again.') };
  }
  for (const clientId of toUnshare) {
    const { error } = await supabase.rpc('unshare_document', { p_document_id: documentId, p_client_id: clientId });
    if (error) return { error: userMessage(error, 'Could not change the sharing. Try again.') };
  }

  revalidatePath(`/coach/documents/${documentId}`);
  return { message: 'Sharing saved.' };
}

// A client asks for a download link. The document is read through RLS first, so only a document shared with this client gets a link.
export async function createDocumentLink(documentId: string): Promise<DocumentLinkResult> {
  await requireClient();
  if (!isUuid(documentId)) return { ok: false, error: 'That document could not be found.' };

  const supabase = await createClient();
  const { data: document, error: readError } = await supabase
    .from('documents')
    .select('title, storage_path')
    .eq('id', documentId)
    .maybeSingle();
  if (readError) return { ok: false, error: 'Could not open the document. Try again.' };
  if (!document) return { ok: false, error: 'That document is not shared with you.' };

  const { data, error } = await supabase.storage
    .from(DOCUMENT_BUCKET)
    .createSignedUrl(document.storage_path as string, SIGNED_LINK_SECONDS, {
      download: downloadName(document.title as string),
    });
  if (error || !data) return { ok: false, error: 'Could not prepare the download. Try again.' };
  return { ok: true, url: data.signedUrl };
}
