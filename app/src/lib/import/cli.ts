import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { isIsoDate, localIsoDate } from '@/lib/dates';
import { isUuid } from '@/lib/input';
import type { MediaStorage, RawPut, Sleep } from '@/lib/media/storage';
import { canUseImport, OWNER_ONLY_MESSAGE } from './access';
import { buildImportPlan } from './plan';
import { reviewProblems, summarizePlan, type DryRunSummary } from './review';
import { rollbackWithPhotos, runImport } from './run';
import { sourceProblem } from './source';
import type { ImportReader, RpcCall } from './types';
import { writeZip } from './zip';

// The command-line import. The same plan, apply and rollback code as the Import page. The connection is passed in, so
// the tests can run it on PGlite; scripts/import.mjs builds the real one from the environment.
//
// A run is a dry run unless --commit is given, and --commit also needs --confirm-consent. Every run prints exactly one
// JSON line to stdout and exits 0 or 1. The output carries counts and the same messages the page shows. It never
// prints the token, the coach's email, or a value from the file.

export const USAGE =
  'Usage: npm run import -- <folder-or-zip> --name <batch-name> --coach <coach-email> [--commit --confirm-consent] [--allow ID,ID] [--today YYYY-MM-DD] [--allow-remote]. Or: npm run import -- --rollback <batch-id> --coach <coach-email> [--allow-remote]';

export const REMOTE_MESSAGE = 'The database is not local. Run it against the local development database, or add --allow-remote. Nothing was run.';

const VALUE_OPTIONS = ['--name', '--coach', '--rollback', '--allow', '--today'];

export type Target = 'local' | 'remote';

export type CliDeps = {
  // The address the connection uses. Only its host decides whether the target is local.
  databaseUrl: string;
  // The signed-in user's email and active membership, from the access token. Null when there is no active membership.
  viewer(): Promise<{ email: string | null; accountId: string; role: string } | null>;
  reader(accountId: string): ImportReader;
  rpc: RpcCall;
  storage: MediaStorage;
  put: RawPut;
  sleep: Sleep;
};

export type CliOutput = { line(text: string): void };

export type ImportArgs = {
  mode: 'import';
  input: string;
  name: string;
  coach: string;
  commit: boolean;
  allow: string[];
  today: string;
  allowRemote: boolean;
};

export type RollbackArgs = { mode: 'rollback'; batchId: string; coach: string; allowRemote: boolean };

export type CliArgs = ImportArgs | RollbackArgs;

type Report = Record<string, unknown>;

// True for localhost, 127.0.0.1, [::1], and any name ending in .localhost or .test. Anything else is remote.
export function isLocalDatabaseUrl(value: string): boolean {
  let host: string;
  try {
    host = new URL(value).hostname.toLowerCase();
  } catch {
    return false;
  }
  if (host === '') return false;
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host.endsWith('.localhost') || host.endsWith('.test');
}

export function parseArgs(argv: readonly string[]): { ok: true; args: CliArgs } | { ok: false; message: string } {
  let name: string | null = null;
  let coach: string | null = null;
  let rollback: string | null = null;
  let commit = false;
  let confirmConsent = false;
  let allowRemote = false;
  let allow: string[] = [];
  let today = localIsoDate();
  const positional: string[] = [];
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--commit') commit = true;
    else if (arg === '--confirm-consent') confirmConsent = true;
    else if (arg === '--allow-remote') allowRemote = true;
    else if (VALUE_OPTIONS.includes(arg)) {
      const value = argv[index + 1];
      if (value === undefined || value.startsWith('--')) return { ok: false, message: `Give a value after ${arg}.` };
      index += 1;
      if (arg === '--name') name = value;
      else if (arg === '--coach') coach = value;
      else if (arg === '--rollback') rollback = value;
      else if (arg === '--allow') allow = value.split(',').map((id) => id.trim()).filter((id) => id !== '');
      else {
        if (!isIsoDate(value)) return { ok: false, message: 'Give the date as YYYY-MM-DD after --today.' };
        today = value;
      }
    } else if (arg.startsWith('--')) {
      return { ok: false, message: `Unknown option ${arg.slice(0, 40)}.` };
    } else {
      positional.push(arg);
    }
  }

  if (coach === null || !coach.includes('@')) return { ok: false, message: 'Give the email of the signed-in coach after --coach.' };

  if (rollback !== null) {
    if (positional.length > 0 || name !== null || commit || confirmConsent || allow.length > 0) {
      return { ok: false, message: 'A rollback takes only --rollback, --coach and --allow-remote.' };
    }
    if (!isUuid(rollback.trim())) return { ok: false, message: 'Give the batch id, a UUID, after --rollback.' };
    return { ok: true, args: { mode: 'rollback', batchId: rollback.trim(), coach: coach.trim(), allowRemote } };
  }

  if (positional.length !== 1) return { ok: false, message: 'Give one folder or one .zip file.' };
  if (name === null) return { ok: false, message: 'Give the import name after --name.' };
  const nameMessage = sourceProblem(name);
  if (nameMessage !== null) return { ok: false, message: nameMessage };
  if (commit && !confirmConsent) {
    return { ok: false, message: 'Add --confirm-consent with --commit to run the import. Nothing was written.' };
  }
  return {
    ok: true,
    args: { mode: 'import', input: positional[0], name: name.trim(), coach: coach.trim(), commit, allow, today, allowRemote },
  };
}

// Every file under a folder, by its path relative to the folder, with forward slashes. Links are not followed.
async function collectFiles(root: string, dir: string, files: Record<string, Uint8Array>): Promise<void> {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) await collectFiles(root, full, files);
    else if (entry.isFile()) files[path.relative(root, full).split(path.sep).join('/')] = new Uint8Array(await readFile(full));
  }
  return undefined;
}

export async function readInput(input: string): Promise<{ ok: true; zip: Uint8Array } | { ok: false; message: string }> {
  let info;
  try {
    info = await stat(input);
  } catch {
    return { ok: false, message: 'That folder or file could not be found.' };
  }
  if (info.isDirectory()) {
    const files: Record<string, Uint8Array> = {};
    await collectFiles(input, input, files);
    return { ok: true, zip: writeZip(files) };
  }
  if (info.isFile() && input.toLowerCase().endsWith('.zip')) return { ok: true, zip: new Uint8Array(await readFile(input)) };
  return { ok: false, message: 'Give a folder, or a .zip file.' };
}

function sameEmail(signedIn: string | null, typed: string): boolean {
  return signedIn !== null && signedIn.trim().toLowerCase() === typed.trim().toLowerCase();
}

// Every error is a file that cannot be read or a row with an error. A warning does not count.
function errorCount(summary: DryRunSummary): number {
  return summary.fileProblems.length + summary.issues.filter((item) => item.severity === 'error').length;
}

function summaryFields(summary: DryRunSummary): Report {
  return {
    fileProblems: summary.fileProblems.map((problem) => ({ file: problem.file, message: problem.message })),
    counts: Object.fromEntries(Object.entries(summary.counts).filter(([, count]) => count.rows > 0)),
    clients: summary.clients,
    issues: summary.issues.map((item) => ({ severity: item.severity, file: item.file, row: item.row, message: item.message })),
    conflicts: summary.conflicts,
    under18: summary.under18,
    missingExercises: summary.missingExercises,
    unsupported: summary.unsupported,
    photos: summary.photos,
    matching: summary.matching,
  };
}

function refusal(mode: 'import' | 'rollback' | null, target: Target | null, message: string, extra: Report = {}): Report {
  return { ok: false, mode, target, written: false, message, ...extra };
}

function finish(out: CliOutput, report: Report, exitCode: 0 | 1): 0 | 1 {
  out.line(JSON.stringify(report));
  return exitCode;
}

export async function runCli(argv: readonly string[], deps: CliDeps, out: CliOutput): Promise<number> {
  const parsed = parseArgs(argv);
  if (!parsed.ok) return finish(out, refusal(null, null, parsed.message, { usage: USAGE }), 1);
  const { args } = parsed;
  const target: Target = isLocalDatabaseUrl(deps.databaseUrl) ? 'local' : 'remote';
  if (target === 'remote' && !args.allowRemote) return finish(out, refusal(args.mode, target, REMOTE_MESSAGE), 1);

  const viewer = await deps.viewer();
  if (!viewer) return finish(out, refusal(args.mode, target, 'No active membership was found for this sign-in. Nothing was written.'), 1);
  if (!sameEmail(viewer.email, args.coach)) {
    return finish(out, refusal(args.mode, target, 'The --coach email does not match the signed-in user. Nothing was written.'), 1);
  }
  // Only the account owner can import or roll back. A team coach gets the owner message, and nothing runs.
  const access = canUseImport({ role: 'coach', isOwner: viewer.role === 'owner' });
  if (!access.ok) return finish(out, refusal(args.mode, target, OWNER_ONLY_MESSAGE), 1);

  if (args.mode === 'rollback') return rollbackCommand(args, deps, out, target);
  return importCommand(args, deps, out, target, viewer.accountId);
}

async function importCommand(args: ImportArgs, deps: CliDeps, out: CliOutput, target: Target, accountId: string): Promise<number> {
  const input = await readInput(args.input);
  if (!input.ok) return finish(out, refusal('import', target, input.message), 1);

  const reader = deps.reader(accountId);
  const plan = await buildImportPlan({
    zip: input.zip,
    source: args.name,
    today: args.today,
    reader,
    allowUnder18ExternalIds: args.allow,
  });
  const summary = summarizePlan(plan);
  const errors = errorCount(summary);
  const report: Report = {
    ...summaryFields(summary),
    mode: 'import',
    target,
    written: false,
    ok: errors === 0,
    message: args.commit ? null : 'Dry run. Nothing was written.',
    commit: null,
  };
  if (!args.commit) return finish(out, report, errors === 0 ? 0 : 1);

  // The rules the page applies before a run: a file problem, a conflict ticked through, or a client ticked who is not under 18.
  const problems = reviewProblems(summary, { allowed: args.allow, consentTicked: true });
  if (problems.length > 0) return finish(out, { ...report, ok: false, message: 'Nothing was written.', problems }, 1);

  const result = await runImport(
    {
      zip: input.zip,
      accountId,
      source: args.name,
      today: args.today,
      coachConfirmed: true,
      allowUnder18ExternalIds: args.allow,
    },
    { reader, rpc: deps.rpc, storage: deps.storage, put: deps.put, sleep: deps.sleep },
  );
  if (result.status === 'refused') {
    return finish(out, { ...report, ok: false, message: 'The file has problems. Nothing was written.' }, 1);
  }
  if (result.status === 'failed') return finish(out, { ...report, ok: false, message: result.message }, 1);

  // A row with an error was skipped at apply time; the other rows imported. A photo that did not store also counts as an error.
  const failedPhotos = result.photos.failed.length;
  const ok = errors === 0 && failedPhotos === 0;
  const message = errors > 0 ? 'Import written. Rows with errors were skipped; see the errors above.' : 'Import written.';
  return finish(
    out,
    {
      ...report,
      ok,
      written: true,
      message,
      commit: {
        batchId: result.batchId,
        counts: result.counts,
        exercisesCreated: result.exercisesCreated,
        photos: { uploaded: result.photos.uploaded, failed: result.photos.failed },
      },
    },
    ok ? 0 : 1,
  );
}

async function rollbackCommand(args: RollbackArgs, deps: CliDeps, out: CliOutput, target: Target): Promise<number> {
  const result = await rollbackWithPhotos({ batchId: args.batchId }, { rpc: deps.rpc, storage: deps.storage });
  if (!result.ok) return finish(out, refusal('rollback', target, result.message), 1);
  return finish(
    out,
    {
      ok: true,
      mode: 'rollback',
      target,
      written: true,
      message: 'Rolled back.',
      batchId: args.batchId,
      deleted: result.deleted,
      kept: result.kept,
      photosRemoved: result.photosRemoved,
    },
    0,
  );
}
