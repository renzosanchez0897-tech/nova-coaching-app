import { readFileSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { runCli, type CliDeps } from '@/lib/import/cli';
import { problemRows, summaryRows, type DbCount, type SavedReport } from '@/lib/import/report';
import { readZip } from '@/lib/import/zip';
import { ACCOUNT, U, seed } from './fixtures';
import { MIGRATIONS_DIR, asSuperuser, createDatabase, run, superQuery } from './harness';
import { pgReader, pgRpc } from '../import/adapters';
import { fakeStorage, type FakeStorage } from '../import/fake-storage';
import { writeZip } from '../import/zip-writer';

// The migration report on PGlite: a run saves it on the batch, the owner reads the counts per client, a coach reads
// nothing, and a skipped row is named with its client. The sample's clients keep no emails, so the runs do not conflict.

const MIGRATIONS = [
  '20261118110000_supplements_habits.sql',
  '20261118120000_privacy_supplements_habits.sql',
  '20261118130000_supplements_habits_fixes.sql',
  '20261119100000_import_schema.sql',
  '20261119110000_import_history.sql',
  '20261119120000_import_apply.sql',
  '20261119130000_import_media.sql',
  '20261119140000_import_extensions.sql',
  '20261119150000_client_settings.sql',
  '20261119160000_hide_import_ids.sql',
  '20261119180000_food_aliases.sql',
  '20261119190000_import_report.sql',
];
const TODAY = '2026-11-19';
const SAMPLE = path.resolve(process.cwd(), 'public', 'templates', 'import-sample.zip');
const TEMPLATES = path.resolve(process.cwd(), 'templates', 'import-sample');
const LOCAL = 'http://127.0.0.1:54321';

let db: PGlite;
let fake: FakeStorage;
let scratch: string;
let emails = { owner: '', coach: '' };

function depsFor(who: 'owner' | 'coach'): CliDeps {
  const user = who === 'owner' ? U.ownerA : U.coachA;
  return {
    databaseUrl: LOCAL,
    viewer: async () => ({ email: who === 'owner' ? emails.owner : emails.coach, accountId: ACCOUNT.a, role: who }),
    reader: (accountId) => pgReader(db, user, accountId),
    rpc: pgRpc(db, user),
    storage: fake.storage,
    put: fake.put(),
    sleep: async () => undefined,
  };
}

// The sample with no client emails, and one file optionally replaced. Written to its own folder.
async function sampleZip(name: string, replace: Record<string, string> = {}): Promise<string> {
  const files: Record<string, Uint8Array | string> = Object.fromEntries(readZip(new Uint8Array(readFileSync(SAMPLE))).files);
  files['clients.csv'] = readFileSync(path.join(TEMPLATES, 'clients.csv'), 'utf8').replace(/sample\.[ab]@example\.test/g, '');
  for (const [file, text] of Object.entries(replace)) files[file] = text;
  const file = path.join(scratch, `${name}.zip`);
  await writeFile(file, writeZip(files));
  return file;
}

// One command-line import; the printed report comes back parsed.
async function importSample(who: 'owner' | 'coach', args: string[]): Promise<{ code: number; report: Record<string, unknown> }> {
  const lines: string[] = [];
  const code = await runCli(args, depsFor(who), { line: (text) => lines.push(text) });
  return { code, report: JSON.parse(lines[0]) as Record<string, unknown> };
}

beforeAll(async () => {
  scratch = await mkdtemp(path.join(os.tmpdir(), 'import-report-'));
  db = await createDatabase();
  for (const file of MIGRATIONS) {
    await asSuperuser(db);
    await db.exec(readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8'));
  }
  await seed(db);
  fake = fakeStorage();
  const rows = await superQuery<{ id: string; email: string }>(db, 'select id, email from auth.users where id in ($1, $2)', [U.ownerA, U.coachA]);
  emails = {
    owner: rows.find((row) => row.id === U.ownerA)?.email ?? '',
    coach: rows.find((row) => row.id === U.coachA)?.email ?? '',
  };
});

afterAll(async () => {
  await db?.close();
  await rm(scratch, { recursive: true, force: true });
});

describe('a run saves its report, and the owner reads it per client', () => {
  let cleanBatch = '';

  it('a clean commit saves a report on the batch', async () => {
    const zip = await sampleZip('clean');
    const { code, report } = await importSample('owner', [zip, '--name', 'report-clean', '--coach', emails.owner, '--today', TODAY, '--commit', '--confirm-consent']);
    expect(code).toBe(0);
    cleanBatch = (report.commit as { batchId: string }).batchId;

    const [batch] = await superQuery<{ report: SavedReport | null }>(db, 'select report from public.import_batches where id = $1', [cleanBatch]);
    expect(batch.report?.version).toBe(1);
    expect(batch.report?.clients).toEqual({ new: 3, matched: 0 });
    expect(batch.report?.skipped).toEqual([]);
    expect(batch.report?.photos.failed).toEqual([]);
  });

  it('the owner gets the created rows per client and table', async () => {
    const result = await run<DbCount>(db, U.ownerA, 'select * from public.import_batch_counts($1)', [cleanBatch]);
    expect(result.error).toBeNull();
    const clientOne = result.rows.find((row) => row.client_external_id === 'SC-001' && row.data_table === 'clients');
    expect(clientOne).toMatchObject({ client_name: 'Sample Client A', logged_action: 'created', row_count: 1 });
    expect(result.rows.filter((row) => row.data_table === 'clients').map((row) => row.client_external_id).sort()).toEqual([
      'SC-001',
      'SC-002',
      'SC-003',
    ]);
  });

  it('a coach on the team reads no counts for the batch', async () => {
    const result = await run<DbCount>(db, U.coachA, 'select * from public.import_batch_counts($1)', [cleanBatch]);
    expect(result.error).toBeNull();
    expect(result.rows).toEqual([]);
  });

  it('the summary joins the counts and the saved report into one line per client and table', async () => {
    const result = await run<DbCount>(db, U.ownerA, 'select * from public.import_batch_counts($1)', [cleanBatch]);
    const [batch] = await superQuery<{ report: SavedReport }>(db, 'select report from public.import_batches where id = $1', [cleanBatch]);
    const rows = summaryRows(result.rows, batch.report);
    const clientOne = rows.find((row) => row.clientExternalId === 'SC-001' && row.table === 'clients');
    expect(clientOne).toEqual({ clientExternalId: 'SC-001', clientName: 'Sample Client A', table: 'clients', created: 1, updated: 0, skipped: 0, failed: 0 });
    expect(rows.every((row) => row.clientExternalId !== '' || row.table === 'exercises' || row.table === 'supplements')).toBe(true);
  });
});

describe('a skipped row is named with its client in the report', () => {
  it('a row with a bad date is skipped, and the report names its client', async () => {
    // SC-002's weight row with a date that is not one. The other rows import.
    const sample = readFileSync(path.join(TEMPLATES, 'body_metrics.csv'), 'utf8').trimEnd();
    const body = `${sample}\nBM-BAD,SC-002,weight,not-a-date,70.1,kg\n`;
    const zip = await sampleZip('skipped', { 'body_metrics.csv': body });
    const { report } = await importSample('owner', [zip, '--name', 'report-skipped', '--coach', emails.owner, '--today', TODAY, '--commit', '--confirm-consent']);
    const batchId = (report.commit as { batchId: string }).batchId;

    const [batch] = await superQuery<{ report: SavedReport }>(db, 'select report from public.import_batches where id = $1', [batchId]);
    expect(batch.report.skipped).toEqual([
      expect.objectContaining({ file: 'body_metrics.csv', clientExternalId: 'SC-002', code: 'bad_date' }),
    ]);

    const counts = await run<DbCount>(db, U.ownerA, 'select * from public.import_batch_counts($1)', [batchId]);
    const rows = summaryRows(counts.rows, batch.report);
    expect(rows.find((row) => row.clientExternalId === 'SC-002' && row.table === 'body_metrics')).toMatchObject({ skipped: 1 });

    const problems = problemRows(batch.report);
    expect(problems).toEqual([
      expect.objectContaining({ kind: 'skipped', file: 'body_metrics.csv', clientExternalId: 'SC-002', code: 'bad_date' }),
    ]);
  });
});

describe('import_save_report: only the owner, and only a report object', () => {
  let batchId = '';

  beforeAll(async () => {
    const [batch] = await superQuery<{ id: string }>(db, "select id from public.import_batches where source = 'report-clean'");
    batchId = batch.id;
  });

  it('refuses a coach on the team', async () => {
    const result = await run(db, U.coachA, 'select public.import_save_report($1, $2::jsonb)', [batchId, '{"version":1}']);
    expect(result.error).toContain('not_allowed');
  });

  it('refuses a report that is not an object', async () => {
    const result = await run(db, U.ownerA, 'select public.import_save_report($1, $2::jsonb)', [batchId, '[1,2]']);
    expect(result.error).toContain('invalid_input');
  });

  it('the owner can save a report for an applied batch', async () => {
    const result = await run(db, U.ownerA, 'select public.import_save_report($1, $2::jsonb)', [batchId, '{"version":1,"clients":{"new":3,"matched":0}}']);
    expect(result.error).toBeNull();
  });
});
