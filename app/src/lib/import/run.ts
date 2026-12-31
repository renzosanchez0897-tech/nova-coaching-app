import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { planPhotoPath, uploadPhoto, type MediaStorage, type RawPut, type Sleep } from '@/lib/media/storage';
import { applyImportPlan, rollbackImport, type ApplyCounts } from './apply';
import { buildImportPlan } from './plan';
import { savedReport, type ReportPhotoFailure } from './report';
import { readZip } from './zip';
import type { CreatedExercise, FileProblem, ImportPlan, ImportReader, MatchCounts, PhotoItem, RpcCall } from './types';

// The whole import, from the zip to the photos. The zip is written to a temp directory and read back, and the
// directory and the zip object are removed in a finally block, even when the import fails.
// Errors returned here carry a code and a generic message, never a value from a file.

export type PhotoFailure = ReportPhotoFailure;

export type ImportRunResult =
  | { status: 'refused'; fileProblems: FileProblem[] }
  | { status: 'failed'; code: string; message: string }
  | {
      status: 'applied';
      batchId: string;
      counts: ApplyCounts;
      exercisesCreated: CreatedExercise[];
      matching: MatchCounts;
      photos: { uploaded: number; failed: PhotoFailure[] };
    };

export type ImportRunInput = {
  zip: Uint8Array;
  accountId: string;
  source: string;
  today: string;
  coachConfirmed: boolean;
  allowUnder18ExternalIds?: readonly string[];
};

export type ImportRunDeps = {
  reader: ImportReader;
  rpc: RpcCall;
  storage: MediaStorage;
  put: RawPut;
  sleep: Sleep;
  // Where the temp directory goes. Defaults to the system temp directory.
  tempRoot?: string;
  // Removes the uploaded zip object once the import is over, whatever the outcome.
  removeZip?: () => Promise<void>;
};

export async function runImport(input: ImportRunInput, deps: ImportRunDeps): Promise<ImportRunResult> {
  const directory = await mkdtemp(path.join(deps.tempRoot ?? os.tmpdir(), 'import-'));
  try {
    const zipPath = path.join(directory, 'import.zip');
    await writeFile(zipPath, input.zip);
    const bytes = new Uint8Array(await readFile(zipPath));

    const plan = await buildImportPlan({
      zip: bytes,
      source: input.source,
      today: input.today,
      reader: deps.reader,
      allowUnder18ExternalIds: input.allowUnder18ExternalIds,
    });
    if (!plan.canApply) return { status: 'refused', fileProblems: plan.fileProblems };

    const applied = await applyImportPlan({
      plan,
      accountId: input.accountId,
      source: input.source,
      fileName: 'import.zip',
      coachConfirmed: input.coachConfirmed,
      allowUnder18ExternalIds: input.allowUnder18ExternalIds,
      rpc: deps.rpc,
    });
    if (!applied.ok) return { status: 'failed', code: applied.code, message: applied.message };
    const groups = new Map(plan.payload.exercises.map((row) => [row.name, row.muscle_group] as const));

    const photos = await uploadPhotos({ input, deps, bytes, batchId: applied.batchId, source: input.source, photoItems: plan.photoItems });
    // The group each created exercise is stored with, from the plan's rows.
    const exercisesCreated = applied.exercisesCreated.map((name) => ({ name, muscle_group: groups.get(name) ?? 'Unknown' }));
    await saveReport({ deps, batchId: applied.batchId, plan, counts: applied.counts, exercisesCreated, photos });
    return {
      status: 'applied',
      batchId: applied.batchId,
      counts: applied.counts,
      matching: plan.matching,
      exercisesCreated,
      photos,
    };
  } catch {
    return { status: 'failed', code: 'import_error', message: 'The import stopped unexpectedly. Nothing else was done.' };
  } finally {
    await rm(directory, { recursive: true, force: true }).catch(() => undefined);
    if (deps.removeZip) await deps.removeZip().catch(() => undefined);
  }
}

// The report for the batch, saved through the database so only the owner's applied batch can take it. The import is
// already written at this point, so a failure here is not an error for the run: the download says no report was saved.
async function saveReport(args: {
  deps: ImportRunDeps;
  batchId: string;
  plan: ImportPlan;
  counts: ApplyCounts;
  exercisesCreated: CreatedExercise[];
  photos: { uploaded: number; failed: PhotoFailure[] };
}): Promise<void> {
  const report = savedReport({ plan: args.plan, counts: args.counts, exercisesCreated: args.exercisesCreated, photos: args.photos });
  await args.deps.rpc('import_save_report', { p_batch: args.batchId, p_report: report }).catch(() => undefined);
}

// Stores each photo that passed the checks, then records its row. A photo that fails is reported and the rest go on.
async function uploadPhotos(args: {
  input: ImportRunInput;
  deps: ImportRunDeps;
  bytes: Uint8Array;
  batchId: string;
  source: string;
  photoItems: PhotoItem[];
}): Promise<{ uploaded: number; failed: PhotoFailure[] }> {
  const { input, deps, bytes, batchId, source, photoItems } = args;
  const failed: PhotoFailure[] = [];
  let uploaded = 0;
  if (photoItems.length === 0) return { uploaded, failed };

  // The client ids exist only after the apply, so they are read now.
  const clientIds = new Map<string, string>();
  for (const client of await deps.reader.clients()) {
    if (client.import_source === source && client.external_id !== null) clientIds.set(client.external_id, client.id);
  }
  const files = readZip(bytes).files;

  for (const item of photoItems) {
    const clientId = clientIds.get(item.clientExternalId);
    const body = files.get(item.entry);
    if (!clientId || !body) {
      failed.push({ path: item.relativePath, reason: clientId ? 'missing_bytes' : 'client_not_found', attempts: 0, clientExternalId: item.clientExternalId });
      continue;
    }
    const planned = planPhotoPath(input.accountId, clientId, item.mime, body.length);
    if (!planned.ok) {
      failed.push({ path: item.relativePath, reason: planned.code, attempts: 0, clientExternalId: item.clientExternalId });
      continue;
    }
    const stored = await uploadPhoto({ storage: deps.storage, put: deps.put, sleep: deps.sleep }, { path: planned.value, body, mime: item.mime });
    if (!stored.ok) {
      failed.push({ path: item.relativePath, reason: stored.reason, attempts: stored.attempts, clientExternalId: item.clientExternalId });
      continue;
    }
    const recorded = await deps.rpc('import_media_record', {
      p_account: input.accountId,
      p_batch: batchId,
      p_source: source,
      p_check_in_external_id: item.checkInExternalId,
      p_media_external_id: item.externalId,
      p_storage_path: planned.value,
      p_mime_type: item.mime,
      p_size_bytes: body.length,
      p_row: item.row,
    });
    if (recorded.error) {
      await deps.storage.remove([planned.value]).catch(() => undefined);
      failed.push({ path: item.relativePath, reason: 'record_failed', attempts: stored.attempts, clientExternalId: item.clientExternalId });
      continue;
    }
    uploaded += 1;
  }
  return { uploaded, failed };
}

// A rollback that also removes the photos the batch stored. The list of objects is read first, so a refused rollback
// removes nothing.
export async function rollbackWithPhotos(
  input: { batchId: string },
  deps: { rpc: RpcCall; storage: MediaStorage },
): Promise<{ ok: true; deleted: Record<string, unknown>; kept: Record<string, unknown>; photosRemoved: number } | { ok: false; code: string; message: string }> {
  const listed = await deps.rpc('import_media_paths', { p_batch: input.batchId });
  if (listed.error) return { ok: false, code: 'not_allowed', message: 'The rollback was not started. Nothing was deleted.' };
  const paths = Array.isArray(listed.data) ? listed.data.filter((item): item is string => typeof item === 'string') : [];
  const rolled = await rollbackImport({ batchId: input.batchId, rpc: deps.rpc });
  if (!rolled.ok) return { ok: false, code: rolled.code, message: rolled.message };
  if (paths.length > 0) await deps.storage.remove(paths).catch(() => undefined);
  return { ok: true, deleted: rolled.deleted, kept: rolled.kept, photosRemoved: paths.length };
}
