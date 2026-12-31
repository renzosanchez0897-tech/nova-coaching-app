'use server';

import { randomUUID } from 'node:crypto';
import { isIsoDate } from '@/lib/dates';
import { canUseImport, OWNER_ONLY_MESSAGE } from '@/lib/import/access';
import { importReadMessage } from '@/lib/import/db-errors';
import { buildImportPlan } from '@/lib/import/plan';
import { runImport, rollbackWithPhotos, type ImportRunResult } from '@/lib/import/run';
import { supabaseImportReader, supabaseRpc } from '@/lib/import/supabase';
import { summarizePlan, type DryRunSummary } from '@/lib/import/review';
import { sourceProblem } from '@/lib/import/source';
import { isUuid } from '@/lib/input';
import { CLIENT_MEDIA_BUCKET, IMPORT_UPLOAD_BUCKET, VIEW_URL_SECONDS, createViewUrl } from '@/lib/media/storage';
import { fetchPut, supabaseMediaStorage } from '@/lib/media/supabase';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

// The import, from the browser. Only the account owner can import or roll back: every action below checks that first.
// The zip never passes through an action body (the 11 MB limit): the browser sends it straight to storage with a
// signed upload URL. The server then downloads it into a temp directory, and removes the zip afterwards.

const MAX_ZIP_BYTES = 200 * 1024 * 1024;

export type UploadStart = { ok: true; path: string; url: string } | { ok: false; message: string };

async function ownerAccount(): Promise<{ ok: true; accountId: string } | { ok: false; message: string }> {
  const viewer = await requireCoach();
  const access = canUseImport({ role: 'coach', isOwner: viewer.isOwner });
  if (!access.ok) return { ok: false, message: OWNER_ONLY_MESSAGE };
  return { ok: true, accountId: viewer.accountId };
}

function validInput(path: string, accountId: string, source: string, today: string, allow: readonly string[]): string | null {
  if (!path.startsWith(`${accountId}/`) || path.includes('..') || !path.endsWith('.zip')) return 'That upload could not be found.';
  const nameProblem = sourceProblem(source);
  if (nameProblem) return nameProblem;
  if (!isIsoDate(today)) return 'Check the date.';
  if (!allow.every((id) => typeof id === 'string' && id.length > 0 && id.length <= 200)) return 'Check the list of clients to import under 18.';
  return null;
}

export async function createImportUpload(): Promise<UploadStart> {
  const owner = await ownerAccount();
  if (!owner.ok) return { ok: false, message: owner.message };
  const supabase = await createClient();
  const path = `${owner.accountId}/${randomUUID()}.zip`;
  const { data, error } = await supabase.storage.from(IMPORT_UPLOAD_BUCKET).createSignedUploadUrl(path);
  if (error || !data) return { ok: false, message: 'The upload could not be started. Try again.' };
  return { ok: true, path, url: data.signedUrl };
}

// The dry run: plans the import and writes nothing. Returns counts, every issue, the conflicts, the under-18 rows,
// the missing exercises and the unsupported files.
export async function dryRunImport(input: {
  path: string;
  source: string;
  today: string;
  allowUnder18ExternalIds: string[];
}): Promise<{ ok: true; summary: DryRunSummary } | { ok: false; message: string }> {
  const owner = await ownerAccount();
  if (!owner.ok) return { ok: false, message: owner.message };
  const problem = validInput(input.path, owner.accountId, input.source, input.today, input.allowUnder18ExternalIds);
  if (problem) return { ok: false, message: problem };

  const supabase = await createClient();
  const download = await supabase.storage.from(IMPORT_UPLOAD_BUCKET).download(input.path);
  if (download.error || !download.data) return { ok: false, message: 'That upload could not be found.' };
  const zip = new Uint8Array(await download.data.arrayBuffer());
  if (zip.byteLength > MAX_ZIP_BYTES) return { ok: false, message: 'The zip is too large.' };

  let plan: Awaited<ReturnType<typeof buildImportPlan>>;
  try {
    plan = await buildImportPlan({
      zip,
      source: input.source.trim(),
      today: input.today,
      reader: supabaseImportReader(supabase, owner.accountId),
      allowUnder18ExternalIds: input.allowUnder18ExternalIds,
    });
  } catch (error) {
    // A failed read must come back as a message. An error thrown here would leave the page on "Checking the file".
    console.error('Import dry run failed', error);
    return { ok: false, message: importReadMessage(error) };
  }
  return { ok: true, summary: summarizePlan(plan) };
}

export async function runImportFromUpload(input: {
  path: string;
  source: string;
  today: string;
  coachConfirmed: boolean;
  allowUnder18ExternalIds: string[];
}): Promise<ImportRunResult> {
  const owner = await ownerAccount();
  if (!owner.ok) return { status: 'failed', code: 'owner_only', message: owner.message };
  if (input.coachConfirmed !== true) {
    return { status: 'failed', code: 'consent_not_confirmed', message: 'Tick the box that confirms the consent before the import runs.' };
  }
  const problem = validInput(input.path, owner.accountId, input.source, input.today, input.allowUnder18ExternalIds);
  if (problem) return { status: 'failed', code: 'invalid_input', message: problem };

  const supabase = await createClient();
  const download = await supabase.storage.from(IMPORT_UPLOAD_BUCKET).download(input.path);
  if (download.error || !download.data) return { status: 'failed', code: 'not_found', message: 'That upload could not be found.' };
  const zip = new Uint8Array(await download.data.arrayBuffer());
  if (zip.byteLength > MAX_ZIP_BYTES) return { status: 'failed', code: 'zip_too_large', message: 'The zip is too large.' };

  return runImport(
    {
      zip,
      accountId: owner.accountId,
      source: input.source.trim(),
      today: input.today,
      coachConfirmed: true,
      allowUnder18ExternalIds: input.allowUnder18ExternalIds,
    },
    {
      reader: supabaseImportReader(supabase, owner.accountId),
      rpc: supabaseRpc(supabase),
      storage: supabaseMediaStorage(supabase, CLIENT_MEDIA_BUCKET),
      put: fetchPut,
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      removeZip: async () => {
        await supabase.storage.from(IMPORT_UPLOAD_BUCKET).remove([input.path]);
      },
    },
  );
}

export async function rollbackImportBatch(batchId: string): Promise<{ ok: true; photosRemoved: number } | { ok: false; message: string }> {
  const owner = await ownerAccount();
  if (!owner.ok) return { ok: false, message: owner.message };
  if (!isUuid(batchId)) return { ok: false, message: 'That import could not be found.' };
  const supabase = await createClient();
  const result = await rollbackWithPhotos(
    { batchId },
    { rpc: supabaseRpc(supabase), storage: supabaseMediaStorage(supabase, CLIENT_MEDIA_BUCKET) },
  );
  if (!result.ok) return { ok: false, message: result.message };
  return { ok: true, photosRemoved: result.photosRemoved };
}

// A signed view URL for one photo, for a coach who asks. Created on request. Nothing is stored.
export async function getPhotoViewUrl(mediaId: string): Promise<{ ok: true; url: string; expiresInSeconds: number } | { ok: false; message: string }> {
  await requireCoach();
  if (!isUuid(mediaId)) return { ok: false, message: 'That photo could not be found.' };
  const supabase = await createClient();
  const { data, error } = await supabase.from('check_in_media').select('storage_path').eq('id', mediaId).maybeSingle();
  if (error || !data) return { ok: false, message: 'That photo could not be found.' };
  try {
    const url = await createViewUrl(supabaseMediaStorage(supabase, CLIENT_MEDIA_BUCKET), String(data.storage_path));
    return { ok: true, url, expiresInSeconds: VIEW_URL_SECONDS };
  } catch {
    return { ok: false, message: 'The photo could not be opened. Try again.' };
  }
}
