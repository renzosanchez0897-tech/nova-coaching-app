import type { ImportPlan, RpcCall } from './types';

// Writes a plan through the database function import_apply, and undoes a batch through import_rollback. Both run in
// one transaction on the database side. This module adds the refusals that must hold before the call: consent, and no
// file problems. Database errors are mapped to a short list of codes, so no value from a file reaches a message.

export const KNOWN_DATABASE_CODES = [
  'not_signed_in',
  'not_allowed',
  'consent_not_confirmed',
  'invalid_input',
  'client_not_found',
  'submission_not_found',
  'exercise_not_found',
  'email_conflict',
  'later_import_changed_rows',
  'already_rolled_back',
  'not_found',
  'under_18_refused',
  'supplement_not_found',
  'duplicate_habit_answer',
  'assignment_overlaps',
  'duplicate_coach_note',
] as const;

export type ApplyCounts = Record<string, Record<string, number>>;

export type ApplyResult =
  | { ok: true; batchId: string; counts: ApplyCounts; exercisesCreated: string[] }
  | { ok: false; code: string; message: string };

export type RollbackResult =
  | { ok: true; batchId: string; deleted: Record<string, number>; kept: Record<string, number> }
  | { ok: false; code: string; message: string };

function databaseCode(message: string): string {
  const found = (KNOWN_DATABASE_CODES as readonly string[]).find((code) => message.includes(code));
  return found ?? 'database_error';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export async function applyImportPlan(input: {
  plan: ImportPlan;
  accountId: string;
  source: string;
  fileName: string;
  coachConfirmed: boolean;
  allowUnder18ExternalIds?: readonly string[];
  rpc: RpcCall;
}): Promise<ApplyResult> {
  if (!input.coachConfirmed) {
    return { ok: false, code: 'consent_not_confirmed', message: 'The coach must confirm that the clients agreed to this import first.' };
  }
  if (!input.plan.canApply) {
    return { ok: false, code: 'file_problems', message: 'The file has problems. Fix them and check it again. Nothing was written.' };
  }
  const { data, error } = await input.rpc('import_apply', {
    p_account: input.accountId,
    p_source: input.source.trim(),
    p_file_name: input.fileName,
    p_payload: input.plan.payload,
    p_coach_confirmed: true,
    p_allow_under18: [...(input.allowUnder18ExternalIds ?? [])],
  });
  if (error) {
    return { ok: false, code: databaseCode(error.message), message: 'The import was stopped. Nothing was written.' };
  }
  if (!isRecord(data) || typeof data.batch_id !== 'string' || !isRecord(data.counts)) {
    return { ok: false, code: 'database_error', message: 'The import returned an unexpected answer. Nothing was confirmed.' };
  }
  const exercises = Array.isArray(data.exercises_created) ? data.exercises_created.filter((name): name is string => typeof name === 'string') : [];
  return { ok: true, batchId: data.batch_id, counts: data.counts as ApplyCounts, exercisesCreated: exercises };
}

export async function rollbackImport(input: { batchId: string; rpc: RpcCall }): Promise<RollbackResult> {
  const { data, error } = await input.rpc('import_rollback', { p_batch: input.batchId });
  if (error) {
    return { ok: false, code: databaseCode(error.message), message: 'The rollback was stopped. Nothing was deleted.' };
  }
  if (!isRecord(data) || !isRecord(data.deleted) || !isRecord(data.kept)) {
    return { ok: false, code: 'database_error', message: 'The rollback returned an unexpected answer.' };
  }
  return {
    ok: true,
    batchId: input.batchId,
    deleted: data.deleted as Record<string, number>,
    kept: data.kept as Record<string, number>,
  };
}
