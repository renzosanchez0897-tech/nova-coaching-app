import { readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { runCli, type CliDeps } from '@/lib/import/cli';
import { readZip } from '@/lib/import/zip';
import { mcpTools, type McpContext } from '../../mcp/tools';
import type { Report, Session } from '../../mcp/session';
import { ACCOUNT, U, seed } from '../rls/fixtures';
import { MIGRATIONS_DIR, asSuperuser, createDatabase, superQuery } from '../rls/harness';
import { pgReader, pgRpc } from '../import/adapters';
import { fakeStorage, type FakeStorage } from '../import/fake-storage';
import { writeZip } from '../import/zip-writer';

// The MCP tools on the PGlite database, through the same command-line code as npm run import. The dry run writes
// nothing; a run needs the consent; a rollback removes the batch. The sample's clients keep no emails, so an earlier
// import cannot conflict with this one.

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
const SOURCE = 'mcp-sample';
const SAMPLE = path.resolve(process.cwd(), 'public', 'templates', 'import-sample.zip');
const TEMPLATES = path.resolve(process.cwd(), 'templates', 'import-sample');
const LOCAL = 'http://127.0.0.1:54321';

let db: PGlite;
let fake: FakeStorage;
let coachEmail = '';
let imports = '';
let scratch = '';

const clientCount = async (): Promise<number> =>
  (
    await superQuery<{ n: number }>(db, 'select count(*)::int as n from public.clients where account_id = $1 and import_source = $2', [
      ACCOUNT.a,
      SOURCE,
    ])
  )[0].n;

function depsForOwner(): CliDeps {
  return {
    databaseUrl: LOCAL,
    viewer: async () => ({ email: coachEmail, accountId: ACCOUNT.a, role: 'owner' }),
    reader: (accountId) => pgReader(db, U.ownerA, accountId),
    rpc: pgRpc(db, U.ownerA),
    storage: fake.storage,
    put: fake.put(),
    sleep: async () => undefined,
  };
}

// The same command line as the CLI, with its one JSON line read back.
const session: Session = {
  reads: {
    listClients: async () => [],
    getClient: async () => null,
  },
  toolContext: async () => {
    throw new Error('not used in these tests');
  },
  async runCli(argv) {
    const lines: string[] = [];
    await runCli(argv, depsForOwner(), { line: (text) => lines.push(text) });
    return JSON.parse(lines[0]) as Report;
  },
};

function contextFor(allowRemote = false): McpContext {
  return { coachEmail, importsDir: imports, allowRemote, today: () => TODAY, open: async () => ({ ok: true, session }) };
}

function toolNamed(name: string, context: McpContext = contextFor()) {
  const tool = mcpTools(context).find((candidate) => candidate.name === name);
  if (!tool) throw new Error(`no tool ${name}`);
  return tool;
}

// The sample zip, with its clients' emails removed, written into the imports folder.
async function writeSampleZip(): Promise<void> {
  const files: Record<string, Uint8Array | string> = Object.fromEntries(readZip(new Uint8Array(readFileSync(SAMPLE))).files);
  files['clients.csv'] = readFileSync(path.join(TEMPLATES, 'clients.csv'), 'utf8').replace(/sample\.[ab]@example\.test/g, '');
  await writeFile(path.join(imports, 'mcp-sample.zip'), writeZip(files));
}

beforeAll(async () => {
  scratch = await mkdtemp(path.join(os.tmpdir(), 'mcp-pglite-'));
  imports = path.join(scratch, 'imports');
  await mkdir(imports);
  db = await createDatabase();
  for (const file of MIGRATIONS) {
    await asSuperuser(db);
    await db.exec(readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8'));
  }
  await seed(db);
  fake = fakeStorage();
  const rows = await superQuery<{ id: string; email: string }>(db, 'select id, email from auth.users where id = $1', [U.ownerA]);
  coachEmail = rows[0]?.email ?? '';
  await writeSampleZip();
});

afterAll(async () => {
  await db?.close();
  await rm(scratch, { recursive: true, force: true });
});

describe('the MCP import tools on the local database', () => {
  it('a dry run through the tool reports the sample and writes nothing', async () => {
    const before = await clientCount();
    const result = await toolNamed('import_dry_run').run({ zip_path: 'mcp-sample.zip', name: SOURCE });
    expect(result.isError).toBe(false);
    const report = JSON.parse(result.text) as Report;
    expect(report).toMatchObject({ ok: true, mode: 'import', target: 'local', written: false });
    expect(report.counts).toMatchObject({ clients: { rows: 3, errors: 0 } });
    expect(await clientCount()).toBe(before);
  });

  it('import_run without the coach’s consent writes nothing', async () => {
    const before = await clientCount();
    const result = await toolNamed('import_run').run({ zip_path: 'mcp-sample.zip', name: SOURCE, coach_confirmed_consent: false });
    expect(result.isError).toBe(true);
    expect(await clientCount()).toBe(before);
  });

  it('import_run with the consent writes the sample and records the batch', async () => {
    const result = await toolNamed('import_run').run({ zip_path: 'mcp-sample.zip', name: SOURCE, coach_confirmed_consent: true });
    expect(result.isError).toBe(false);
    const report = JSON.parse(result.text) as Report & { commit?: { batchId: string } };
    expect(report).toMatchObject({ ok: true, written: true });
    expect(await clientCount()).toBe(3);

    const batch = await superQuery<{ status: string; coach_confirmed_at: string | null }>(
      db,
      'select status, coach_confirmed_at from public.import_batches where id = $1',
      [report.commit?.batchId],
    );
    expect(batch[0].status).toBe('applied');
    expect(batch[0].coach_confirmed_at).not.toBeNull();
  });

  it('import_rollback removes the batch and its clients', async () => {
    const batch = await superQuery<{ id: string }>(
      db,
      'select id from public.import_batches where account_id = $1 and source = $2 and status = $3',
      [ACCOUNT.a, SOURCE, 'applied'],
    );
    const result = await toolNamed('import_rollback').run({ batch_id: batch[0].id });
    expect(result.isError).toBe(false);
    expect(await clientCount()).toBe(0);
  });
});
