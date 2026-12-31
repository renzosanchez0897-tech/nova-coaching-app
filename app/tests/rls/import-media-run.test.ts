import { readFileSync } from 'node:fs';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { rollbackWithPhotos, runImport, type ImportRunDeps } from '@/lib/import/run';
import { readZip } from '@/lib/import/zip';
import { pgReader, pgRpc } from '../import/adapters';
import { fakeStorage, type FakeStorage } from '../import/fake-storage';
import { writeZip } from '../import/zip-writer';
import { ACCOUNT, U, seed } from './fixtures';
import { MIGRATIONS_DIR, asSuperuser, createDatabase, superQuery } from './harness';

// The importer's photo path, end to end on PGlite: the zip, the apply, signed uploads (with a stubbed PUT and an
// in-memory storage), the verified rows, the failure report, the cleanup, and the rollback that removes the photos.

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
];
const TODAY = '2026-11-19';
const SAMPLE_ZIP = path.resolve(process.cwd(), 'public', 'templates', 'import-sample.zip');

let db: PGlite;
let sampleFiles: Map<string, Uint8Array>;

const sampleZip = (): Uint8Array => new Uint8Array(readFileSync(SAMPLE_ZIP));

// The sample without client emails, so this account's clients are new and are not matched by email to another run.
function sampleWithoutEmails(): Uint8Array {
  const files: Record<string, Uint8Array | string> = Object.fromEntries(sampleFiles);
  const clients = readFileSync(path.resolve(process.cwd(), 'templates', 'import-sample', 'clients.csv'), 'utf8');
  files['clients.csv'] = clients.replace(/sample\.[ab]@example\.test/g, '');
  return writeZip(files);
}

function depsFor(account: string, user: string, fake: FakeStorage, script?: Parameters<FakeStorage['put']>[0]): ImportRunDeps {
  return {
    reader: pgReader(db, user, account),
    rpc: pgRpc(db, user),
    storage: fake.storage,
    put: fake.put(script),
    sleep: async () => undefined,
  };
}

async function tempRoot(): Promise<string> {
  return mkdtemp(path.join(os.tmpdir(), 'import-root-'));
}

beforeAll(async () => {
  db = await createDatabase();
  for (const file of MIGRATIONS) {
    await asSuperuser(db);
    await db.exec(readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8'));
  }
  await seed(db);
  sampleFiles = readZip(sampleZip()).files;
});

afterAll(async () => {
  await db?.close();
});

describe('the sample, end to end: the photos are stored and recorded, and the rows are logged', () => {
  let batchId = '';
  const fake = fakeStorage();

  it('applies the sample, stores its three photos, and writes one check_in_media row per verified photo', async () => {
    const result = await runImport(
      { zip: sampleZip(), accountId: ACCOUNT.a, source: 'photos-a', today: TODAY, coachConfirmed: true },
      depsFor(ACCOUNT.a, U.ownerA, fake),
    );
    expect(result.status).toBe('applied');
    if (result.status !== 'applied') return;
    batchId = result.batchId;
    expect(result.photos).toEqual({ uploaded: 3, failed: [] });
    expect(result.exercisesCreated).toEqual(expect.arrayContaining([
      { name: 'Sample unassigned lift', muscle_group: 'Unassigned' },
      { name: 'Bench press', muscle_group: 'Chest' },
    ]));

    const rows = await superQuery<{ storage_path: string; mime_type: string; size_bytes: number }>(
      db,
      `select storage_path, mime_type, size_bytes from public.check_in_media where account_id = $1 order by storage_path`,
      [ACCOUNT.a],
    );
    expect(rows).toHaveLength(3);
    for (const row of rows) {
      expect(row.storage_path).toMatch(new RegExp(`^${ACCOUNT.a}/[0-9a-f-]{36}/[0-9a-f-]{36}\\.png$`));
      expect(row.mime_type).toBe('image/png');
      expect(fake.objects.get(row.storage_path)?.size).toBe(row.size_bytes);
    }
    const logged = await superQuery<{ n: number }>(
      db,
      `select count(*)::int as n from public.import_batch_rows where batch_id = $1 and table_name = 'check_in_media' and action = 'created'`,
      [batchId],
    );
    expect(logged[0].n).toBe(3);
  });

  it('a rollback removes the rows the batch created and the stored photos it recorded', async () => {
    const result = await rollbackWithPhotos({ batchId }, { rpc: pgRpc(db, U.ownerA), storage: fake.storage });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.photosRemoved).toBe(3);
    expect(fake.objects.size).toBe(0);
    const left = await superQuery<{ n: number }>(db, 'select count(*)::int as n from public.check_in_media where account_id = $1', [ACCOUNT.a]);
    expect(left[0].n).toBe(0);
  });
});

describe('retry and the failure report: a 5xx is retried, a 4xx is reported, and the rest go on', () => {
  it('reports the photo that got a 403 with its path and reason, and stores the other two', async () => {
    const fake = fakeStorage();
    // Call 1 is the first photo: a 503, then a 201 on the retry. Call 3 is the second photo: a 403 (not retried).
    const script = (call: number) => (call === 1 ? 503 : call === 3 ? 403 : 201);
    const result = await runImport(
      { zip: sampleWithoutEmails(), accountId: ACCOUNT.b, source: 'photos-b', today: TODAY, coachConfirmed: true },
      depsFor(ACCOUNT.b, U.ownerB, fake, script),
    );
    expect(result.status).toBe('applied');
    if (result.status !== 'applied') return;
    expect(result.photos.uploaded).toBe(2);
    expect(result.photos.failed).toEqual([
      { path: 'photos/SC-001/2026-09-07-side.png', reason: 'client_error', attempts: 1, clientExternalId: 'SC-001' },
    ]);
    const stored = await superQuery<{ n: number }>(db, 'select count(*)::int as n from public.check_in_media where account_id = $1', [ACCOUNT.b]);
    expect(stored[0].n).toBe(2);
  });

  it('a row that cannot be recorded removes its stored object and is reported as record_failed', async () => {
    const fake = fakeStorage();
    const deps = depsFor(ACCOUNT.b, U.ownerB, fake);
    const realRpc = deps.rpc;
    deps.rpc = async (name, args) => (name === 'import_media_record' ? { data: null, error: { message: 'refused' } } : realRpc(name, args));
    const before = (await superQuery<{ n: number }>(db, 'select count(*)::int as n from public.check_in_media where account_id = $1', [ACCOUNT.b]))[0].n;
    const result = await runImport({ zip: sampleWithoutEmails(), accountId: ACCOUNT.b, source: 'photos-b2', today: TODAY, coachConfirmed: true }, deps);
    expect(result.status).toBe('applied');
    if (result.status !== 'applied') return;
    expect(result.photos.uploaded).toBe(0);
    expect(result.photos.failed.map((item) => item.reason)).toEqual(['record_failed', 'record_failed', 'record_failed']);
    expect(fake.objects.size).toBe(0);
    const after = (await superQuery<{ n: number }>(db, 'select count(*)::int as n from public.check_in_media where account_id = $1', [ACCOUNT.b]))[0].n;
    expect(after).toBe(before);
  });
});

describe('cleanup: the temp directory and the zip are removed, even when the import fails', () => {
  it('a refused confirmation stops the import and still removes the temp copy and the zip', async () => {
    const root = await tempRoot();
    const fake = fakeStorage();
    const removeZip = vi.fn(async () => undefined);
    const result = await runImport(
      { zip: sampleWithoutEmails(), accountId: ACCOUNT.b, source: 'cleanup-a', today: TODAY, coachConfirmed: false },
      { ...depsFor(ACCOUNT.b, U.ownerB, fake), tempRoot: root, removeZip },
    );
    expect(result.status).toBe('failed');
    expect(await readdir(root)).toEqual([]);
    expect(removeZip).toHaveBeenCalledTimes(1);
    await rm(root, { recursive: true, force: true });
  });

  it('an unexpected error while reading the reference data still removes the temp copy and the zip', async () => {
    const root = await tempRoot();
    const fake = fakeStorage();
    const removeZip = vi.fn(async () => undefined);
    const deps = depsFor(ACCOUNT.b, U.ownerB, fake);
    const failingReader = { ...deps.reader, clients: async () => { throw new Error('boom'); } };
    const result = await runImport(
      { zip: sampleWithoutEmails(), accountId: ACCOUNT.b, source: 'cleanup-b', today: TODAY, coachConfirmed: true },
      { ...deps, reader: failingReader, tempRoot: root, removeZip },
    );
    expect(result).toEqual({ status: 'failed', code: 'import_error', message: 'The import stopped unexpectedly. Nothing else was done.' });
    expect(await readdir(root)).toEqual([]);
    expect(removeZip).toHaveBeenCalledTimes(1);
    await rm(root, { recursive: true, force: true });
  });

  it('a file that is not a zip is refused, and the temp copy is removed', async () => {
    const root = await tempRoot();
    const result = await runImport(
      { zip: new TextEncoder().encode('not a zip'), accountId: ACCOUNT.b, source: 'cleanup-c', today: TODAY, coachConfirmed: true },
      { ...depsFor(ACCOUNT.b, U.ownerB, fakeStorage()), tempRoot: root },
    );
    expect(result.status).toBe('refused');
    expect(await readdir(root)).toEqual([]);
    await rm(root, { recursive: true, force: true });
  });
});

describe('no personal data in the batch rows of the photo step', () => {
  it('the check_in_media log messages carry only the row number', async () => {
    const messages = await superQuery<{ message: string | null }>(db, `select message from public.import_batch_rows where table_name = 'check_in_media'`);
    expect(messages.length).toBeGreaterThan(0);
    for (const row of messages) {
      expect(row.message).toMatch(/^check_in_media\.csv row \d+$/);
    }
  });

  it('a photo run writes nothing to the console', async () => {
    const spies = [vi.spyOn(console, 'log'), vi.spyOn(console, 'warn'), vi.spyOn(console, 'error')];
    try {
      await runImport(
        { zip: sampleWithoutEmails(), accountId: ACCOUNT.b, source: 'console-photos', today: TODAY, coachConfirmed: true },
        depsFor(ACCOUNT.b, U.ownerB, fakeStorage()),
      );
      for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });
});
