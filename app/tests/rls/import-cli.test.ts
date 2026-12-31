import { readFileSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { OWNER_ONLY_MESSAGE } from '@/lib/import/access';
import { isLocalDatabaseUrl, REMOTE_MESSAGE, runCli, type CliDeps } from '@/lib/import/cli';
import { SOURCE_MESSAGE } from '@/lib/import/source';
import { readZip } from '@/lib/import/zip';
import { ACCOUNT, U, seed } from './fixtures';
import { MIGRATIONS_DIR, asSuperuser, createDatabase, superQuery } from './harness';
import { pgReader, pgRpc } from '../import/adapters';
import { fakeStorage, type FakeStorage } from '../import/fake-storage';
import { writeZip } from '../import/zip-writer';

// The command-line import on PGlite, with the same plan, apply and rollback code as the page. A dry run writes nothing.
// A commit needs --confirm-consent. A rollback removes the batch. A row with an error is skipped, the other rows import,
// and the exit code is 1. A remote URL is refused without --allow-remote. The owner rule and the --coach match hold.
// The PGlite tests use a local URL, so they count as local.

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
const SAMPLE = path.resolve(process.cwd(), 'public', 'templates', 'import-sample.zip');
const TEMPLATES = path.resolve(process.cwd(), 'templates', 'import-sample');
const APP = process.cwd();
const LOCAL = 'http://127.0.0.1:54321';
const REMOTE = 'https://project.example.supabase.co';
const PERSONAL = ['Sample Client', 'sample.a@example.test', '1990-04-12', '+1 555 0100'];

type Report = {
  ok: boolean;
  mode?: string | null;
  target?: string | null;
  written: boolean;
  message: string | null;
  counts?: Record<string, { rows: number; ready: number; errors: number; warnings: number }>;
  clients?: { new: number; matched: number };
  issues?: { severity: string; file: string; row: number | null; message: string }[];
  photos?: { found: number; ready: number; pendingUpload: number; skippedVideo: number };
  commit?: { batchId: string; counts: Record<string, Record<string, number>>; exercisesCreated: { name: string; muscle_group: string }[]; photos: { uploaded: number; failed: unknown[] } } | null;
  deleted?: Record<string, Record<string, number>>;
  photosRemoved?: number;
};

let db: PGlite;
let fake: FakeStorage;
let emails = { owner: '', coach: '' };
let sampleBatch = '';

function depsFor(who: 'owner' | 'coach', overrides: Partial<CliDeps> = {}): CliDeps {
  const user = who === 'owner' ? U.ownerA : U.coachA;
  return {
    databaseUrl: LOCAL,
    viewer: async () => ({ email: who === 'owner' ? emails.owner : emails.coach, accountId: ACCOUNT.a, role: who }),
    reader: (accountId) => pgReader(db, user, accountId),
    rpc: pgRpc(db, user),
    storage: fake.storage,
    put: fake.put(),
    sleep: async () => undefined,
    ...overrides,
  };
}

function output(): { lines: string[]; out: { line(text: string): void } } {
  const lines: string[] = [];
  return { lines, out: { line: (text: string) => void lines.push(text) } };
}

// The command prints exactly one JSON line.
function reportOf(lines: string[]): Report {
  expect(lines).toHaveLength(1);
  return JSON.parse(lines[0]) as Report;
}

const count = async (sql: string, params: unknown[] = []): Promise<number> =>
  (await superQuery<{ n: number }>(db, sql, params))[0].n;

const clientsNamed = (source: string): Promise<number> =>
  count('select count(*)::int as n from public.clients where account_id = $1 and import_source = $2', [ACCOUNT.a, source]);

// The sample with its client emails removed (so its clients do not conflict with an earlier import's), and some files replaced.
async function zipFile(replace: Record<string, string> = {}): Promise<{ dir: string; file: string }> {
  const files: Record<string, Uint8Array | string> = Object.fromEntries(readZip(new Uint8Array(readFileSync(SAMPLE))).files);
  files['clients.csv'] = readFileSync(path.join(TEMPLATES, 'clients.csv'), 'utf8').replace(/sample\.[ab]@example\.test/g, '');
  for (const [name, text] of Object.entries(replace)) files[name] = text;
  const dir = await mkdtemp(path.join(os.tmpdir(), 'cli-import-'));
  const file = path.join(dir, 'import.zip');
  await writeFile(file, writeZip(files));
  return { dir, file };
}

beforeAll(async () => {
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
});

describe('the sample: a dry run writes nothing, a commit writes it', () => {
  it('a dry run prints one JSON summary with the counts, and writes nothing', async () => {
    const before = await clientsNamed('cli-sample');
    const { lines, out } = output();
    const code = await runCli([SAMPLE, '--name', 'cli-sample', '--coach', emails.owner, '--today', TODAY], depsFor('owner'), out);
    expect(code).toBe(0);
    const report = reportOf(lines);
    expect(report).toMatchObject({ ok: true, mode: 'import', target: 'local', written: false, message: 'Dry run. Nothing was written.' });
    expect(report.counts?.clients).toMatchObject({ rows: 3, ready: 3, errors: 0 });
    expect(report.clients).toEqual({ new: 3, matched: 0 });
    expect(report.photos?.found).toBe(3);
    expect(await clientsNamed('cli-sample')).toBe(before);
  });

  it('--commit without --confirm-consent is refused with a plain message, and writes nothing', async () => {
    const { lines, out } = output();
    const code = await runCli([SAMPLE, '--name', 'cli-sample', '--coach', emails.owner, '--commit', '--today', TODAY], depsFor('owner'), out);
    expect(code).toBe(1);
    expect(reportOf(lines)).toMatchObject({
      ok: false,
      written: false,
      message: 'Add --confirm-consent with --commit to run the import. Nothing was written.',
    });
    expect(await clientsNamed('cli-sample')).toBe(0);
  });

  it('--commit with --confirm-consent writes the sample and its photos, and prints no personal value', async () => {
    const { lines, out } = output();
    const code = await runCli(
      [SAMPLE, '--name', 'cli-sample', '--coach', emails.owner, '--commit', '--confirm-consent', '--today', TODAY],
      depsFor('owner'),
      out,
    );
    expect(code).toBe(0);
    const report = reportOf(lines);
    expect(report).toMatchObject({ ok: true, written: true });
    expect(report.commit?.counts.clients).toEqual({ created: 3 });
    expect(report.commit?.photos).toEqual({ uploaded: 3, failed: [] });
    sampleBatch = report.commit?.batchId ?? '';
    expect(sampleBatch).toMatch(/^[0-9a-f-]{36}$/);
    expect(await clientsNamed('cli-sample')).toBe(3);
    expect(await count('select count(*)::int as n from public.check_in_media where account_id = $1', [ACCOUNT.a])).toBe(3);
    const text = lines.join('\n');
    for (const personal of PERSONAL) expect(text).not.toContain(personal);
    expect(text).not.toContain(emails.owner);
  });

  it('a team coach is refused with the owner message, and nothing is written', async () => {
    const { lines, out } = output();
    const code = await runCli(
      [SAMPLE, '--name', 'cli-refused', '--coach', emails.coach, '--commit', '--confirm-consent', '--today', TODAY],
      depsFor('coach'),
      out,
    );
    expect(code).toBe(1);
    expect(reportOf(lines)).toMatchObject({ ok: false, written: false, message: OWNER_ONLY_MESSAGE });
    expect(await clientsNamed('cli-refused')).toBe(0);
  });

  it('--coach must match the signed-in user, or nothing runs', async () => {
    const { lines, out } = output();
    const code = await runCli(
      [SAMPLE, '--name', 'cli-mismatch', '--coach', emails.coach, '--commit', '--confirm-consent', '--today', TODAY],
      depsFor('owner'),
      out,
    );
    expect(code).toBe(1);
    expect(reportOf(lines)).toMatchObject({
      ok: false,
      written: false,
      message: 'The --coach email does not match the signed-in user. Nothing was written.',
    });
    expect(await clientsNamed('cli-mismatch')).toBe(0);
  });

  it('--rollback removes the batch: its clients, photos and rows go', async () => {
    const { lines, out } = output();
    const code = await runCli(['--rollback', sampleBatch, '--coach', emails.owner], depsFor('owner'), out);
    expect(code).toBe(0);
    const report = reportOf(lines);
    expect(report).toMatchObject({ ok: true, mode: 'rollback', written: true, photosRemoved: 3 });
    expect(report.deleted?.clients).toEqual({ deleted: 3 });
    expect(await clientsNamed('cli-sample')).toBe(0);
    expect(await count('select count(*)::int as n from public.check_in_media where account_id = $1', [ACCOUNT.a])).toBe(0);
    expect(fake.objects.size).toBe(0);
  });

  it('a second rollback of the same batch is refused', async () => {
    const { lines, out } = output();
    const code = await runCli(['--rollback', sampleBatch, '--coach', emails.owner], depsFor('owner'), out);
    expect(code).toBe(1);
    expect(reportOf(lines)).toMatchObject({ ok: false, written: false });
  });
});

describe('a row with an error', () => {
  it('is skipped, the other rows import, and the exit code is 1', async () => {
    const metrics = readFileSync(path.join(TEMPLATES, 'body_metrics.csv'), 'utf8') + 'BM-099,SC-001,height,2026-09-02,170,cm\n';
    const zip = await zipFile({ 'body_metrics.csv': metrics });
    try {
      const { lines, out } = output();
      const code = await runCli(
        [zip.file, '--name', 'cli-broken', '--coach', emails.owner, '--commit', '--confirm-consent', '--today', TODAY],
        depsFor('owner'),
        out,
      );
      expect(code).toBe(1);
      const report = reportOf(lines);
      expect(report).toMatchObject({ ok: false, written: true });
      expect(report.issues?.some((item) => item.severity === 'error' && item.file === 'body_metrics.csv' && item.row === 10)).toBe(true);
      expect(report.commit?.counts.body_metrics).toEqual({ created: 8 });
      expect(report.commit?.photos.uploaded).toBe(3);
    } finally {
      await rm(zip.dir, { recursive: true, force: true });
    }
  });
});

describe('usage errors exit 1 with one plain message', () => {
  it('each usage error is refused with its own message, and nothing runs', async () => {
    const owner = emails.owner;
    const cases: [string[], string][] = [
      [['--name', 'x', '--coach', owner], 'Give one folder or one .zip file.'],
      [[SAMPLE, '--coach', owner], 'Give the import name after --name.'],
      [[SAMPLE, '--name', 'bad/name', '--coach', owner], SOURCE_MESSAGE],
      [[SAMPLE, '--name', 'a'.repeat(41), '--coach', owner], SOURCE_MESSAGE],
      [[SAMPLE, '--name', 'x'], 'Give the email of the signed-in coach after --coach.'],
      [[SAMPLE, '--name', 'x', '--coach', owner, '--bogus'], 'Unknown option --bogus.'],
      [['--rollback', 'not-a-uuid', '--coach', owner], 'Give the batch id, a UUID, after --rollback.'],
      [
        ['--rollback', '00000000-0000-4000-8000-000000000001', '--name', 'x', '--coach', owner],
        'A rollback takes only --rollback, --coach and --allow-remote.',
      ],
      [['/no/such/folder', '--name', 'x', '--coach', owner], 'That folder or file could not be found.'],
    ];
    for (const [argv, message] of cases) {
      const { lines, out } = output();
      const code = await runCli(argv, depsFor('owner'), out);
      expect(code, argv.join(' ')).toBe(1);
      expect(reportOf(lines)).toMatchObject({ ok: false, written: false, message });
    }
  });
});

describe('the database must be local', () => {
  it('a remote URL without --allow-remote is refused, and nothing runs', async () => {
    const base = depsFor('owner');
    const viewer = vi.fn(base.viewer);
    const rpc = vi.fn(base.rpc);
    const { lines, out } = output();
    const code = await runCli(
      [SAMPLE, '--name', 'cli-remote', '--coach', emails.owner, '--commit', '--confirm-consent', '--today', TODAY],
      depsFor('owner', { databaseUrl: REMOTE, viewer, rpc }),
      out,
    );
    expect(code).toBe(1);
    expect(reportOf(lines)).toMatchObject({ ok: false, target: 'remote', written: false, message: REMOTE_MESSAGE });
    expect(viewer).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it('with --allow-remote a remote URL runs the dry run, and the report says remote', async () => {
    const zip = await zipFile();
    try {
      const { lines, out } = output();
      const code = await runCli(
        [zip.file, '--name', 'cli-remote-dry', '--coach', emails.owner, '--today', TODAY, '--allow-remote'],
        depsFor('owner', { databaseUrl: REMOTE }),
        out,
      );
      expect(code).toBe(0);
      expect(reportOf(lines)).toMatchObject({ ok: true, target: 'remote', written: false });
    } finally {
      await rm(zip.dir, { recursive: true, force: true });
    }
  });

  it('only localhost, the IPv6 loopback, and a .localhost or .test name count as local', () => {
    const local = ['http://localhost:54321', 'http://127.0.0.1:54321', 'http://[::1]:54321', 'http://api.coaching.test', 'http://dev.localhost:3000', 'HTTP://LOCALHOST:54321'];
    const remote = [REMOTE, 'https://localhost.example.com', 'https://127.0.0.1.nip.io', 'https://test.example.com', 'http://evil.test.example.com', 'not a url', ''];
    for (const url of local) expect(isLocalDatabaseUrl(url), url).toBe(true);
    for (const url of remote) expect(isLocalDatabaseUrl(url), url).toBe(false);
  });

  it('the script refuses a remote URL before it signs in, and prints no value', () => {
    const run = spawnSync(process.execPath, ['scripts/import.mjs', SAMPLE, '--name', 'x', '--coach', 'owner@example.test'], {
      cwd: APP,
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH ?? '',
        NODE_ENV: 'test',
        NEXT_PUBLIC_SUPABASE_URL: REMOTE,
        NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon-value-for-test',
        IMPORT_ACCESS_TOKEN: 'token-value-for-test',
      },
    });
    expect(run.status).toBe(1);
    expect(JSON.parse(run.stdout.trim())).toMatchObject({ ok: false, target: 'remote', message: REMOTE_MESSAGE });
    expect(run.stdout).not.toContain('token-value-for-test');
    expect(run.stdout).not.toContain('anon-value-for-test');
  });

  it('the script prints the names of the settings it needs and exits 1, without any value', () => {
    const run = spawnSync(process.execPath, ['scripts/import.mjs', SAMPLE, '--name', 'x'], {
      cwd: APP,
      encoding: 'utf8',
      env: { PATH: process.env.PATH ?? '', NODE_ENV: 'test' },
    });
    expect(run.status).toBe(1);
    expect(run.stdout).toContain('NEXT_PUBLIC_SUPABASE_URL');
    expect(run.stdout).toContain('IMPORT_ACCESS_TOKEN');
    expect(JSON.parse(run.stdout.trim())).toMatchObject({ ok: false, written: false });
  });
});

describe('the entry point and the npm script', () => {
  it('Node loads the command-line code through the resolver', () => {
    const resolver = pathToFileURL(path.join(APP, 'scripts', 'ts-resolver.mjs')).href;
    const cli = pathToFileURL(path.join(APP, 'src', 'lib', 'import', 'cli.ts')).href;
    const code = `import { registerHooks } from 'node:module'; import { resolve } from '${resolver}'; registerHooks({ resolve }); const m = await import('${cli}'); console.log(typeof m.runCli);`;
    const run = spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd: APP, encoding: 'utf8' });
    expect(run.status, run.stderr).toBe(0);
    expect(run.stdout.trim()).toBe('function');
  });

  it('package.json runs the entry point for npm run import', () => {
    const pkg = JSON.parse(readFileSync(path.join(APP, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
    expect(pkg.scripts.import).toBe('node scripts/import.mjs');
  });
});
