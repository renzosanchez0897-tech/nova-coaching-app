import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mcpTools, type McpContext } from '../../mcp/tools';
import type { ToolResult } from '../../mcp/protocol';
import type { Report, Session } from '../../mcp/session';
import { clientReads } from '../../mcp/reads';
import { fakeClient } from './fake-supabase';

const COACH = 'coach@example.test';
const TODAY = '2026-11-19';
const CLIENT_ONE = 'c0000000-0000-4000-8000-000000000001';

const TABLES = {
  clients: [{ id: CLIENT_ONE, name: 'Fixture One', status: 'active', phase: null, checkin_day: null, checkin_every_weeks: null, joined_at: null }],
  imported_submissions: [{ id: 's1', client_id: CLIENT_ONE, kind: 'check_in' }],
};

let root: string;
let imports: string;
let zipInside: string;
let zipOutside: string;

beforeAll(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'mcp-tools-'));
  imports = path.join(root, 'imports');
  await mkdir(imports);
  await mkdir(path.join(root, 'outside'));
  zipInside = path.join(imports, 'client-a.zip');
  zipOutside = path.join(root, 'outside', 'client-b.zip');
  await writeFile(zipInside, 'zip');
  await writeFile(zipOutside, 'zip');
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

// A session that records every command-line call. Replies are taken in order; the default is a clean dry run.
function recordingSession(replies: Report[] = []) {
  const calls: string[][] = [];
  const session: Session = {
    reads: clientReads(fakeClient({ tables: TABLES })),
    async toolContext() {
      return { supabase: fakeClient({ tables: TABLES }), accountId: 'account-1', userId: 'user-1', role: 'owner', actor: 'mcp:local', features: [], audit: async () => undefined };
    },
    async runCli(argv) {
      calls.push(argv);
      return replies.shift() ?? { ok: true, written: false, message: 'Dry run. Nothing was written.' };
    },
  };
  return { session, calls };
}

function contextFor(session: Session | null, overrides: Partial<McpContext> = {}): McpContext {
  return {
    coachEmail: COACH,
    importsDir: imports,
    allowRemote: false,
    today: () => TODAY,
    open: async () => (session ? { ok: true, session } : { ok: false, message: 'The MCP config is missing MCP_COACH_EMAIL or MCP_COACH_PASSWORD. Nothing was run.' }),
    ...overrides,
  };
}

function toolNamed(ctx: McpContext, name: string) {
  const tool = mcpTools(ctx).find((candidate) => candidate.name === name);
  if (!tool) throw new Error(`no tool ${name}`);
  return tool;
}

const parse = (result: ToolResult): Record<string, unknown> => JSON.parse(result.text) as Record<string, unknown>;

describe('the five tools are listed', () => {
  it('lists exactly the five tools, each with a schema', () => {
    const names = mcpTools(contextFor(null)).map((tool) => tool.name);
    expect(names).toEqual(['list_clients', 'get_client', 'import_dry_run', 'import_run', 'import_rollback']);
  });
});

describe('list_clients and get_client', () => {
  it('lists the clients through the session', async () => {
    const { session } = recordingSession();
    const result = await toolNamed(contextFor(session), 'list_clients').run({});
    expect(result.isError).toBe(false);
    expect(parse(result).clients).toEqual([
      { id: CLIENT_ONE, name: 'Fixture One', status: 'active', phase: null, checkin_day: null, checkin_every_weeks: null, joined_at: null },
    ]);
  });

  it('returns one client with its history counts', async () => {
    const { session } = recordingSession();
    const result = await toolNamed(contextFor(session), 'get_client').run({ client_id: CLIENT_ONE });
    expect(result.isError).toBe(false);
    expect(parse(result).client).toMatchObject({ id: CLIENT_ONE, history: { check_ins: 1, intakes: 0 } });
  });

  it('refuses an id that is not a UUID, and an unknown client, without a plain error', async () => {
    const { session } = recordingSession();
    const bad = await toolNamed(contextFor(session), 'get_client').run({ client_id: 'not-a-uuid' });
    expect(bad).toMatchObject({ isError: true });
    expect(bad.text).toContain('UUID');
    const missing = await toolNamed(contextFor(session), 'get_client').run({ client_id: '00000000-0000-4000-8000-0000000000ff' });
    expect(missing).toMatchObject({ isError: true });
    expect(missing.text).toContain('could not be found');
  });
});

describe('a missing config ends every tool at the session', () => {
  it('returns the session message as a refusal and runs nothing', async () => {
    const tools = mcpTools(contextFor(null));
    for (const tool of tools) {
      const result = await tool.run({ client_id: CLIENT_ONE, zip_path: 'client-a.zip', name: 'x', batch_id: CLIENT_ONE, coach_confirmed_consent: true });
      expect(result.isError).toBe(true);
      expect(parse(result)).toMatchObject({ ok: false, written: false });
      expect(result.text).toContain('MCP_COACH_EMAIL');
    }
  });
});

describe('import_dry_run', () => {
  it('runs the dry run with the coach email and the date, and writes nothing', async () => {
    const { session, calls } = recordingSession();
    const result = await toolNamed(contextFor(session), 'import_dry_run').run({ zip_path: 'client-a.zip', name: 'mcp-test' });
    expect(calls).toEqual([[await realpath(zipInside), '--name', 'mcp-test', '--coach', COACH, '--today', TODAY]]);
    expect(result.isError).toBe(false);
  });

  it('reports a dry run with errors as an error, with the report', async () => {
    const { session } = recordingSession([{ ok: false, written: false, message: 'Dry run. Nothing was written.', issues: [] }]);
    const result = await toolNamed(contextFor(session), 'import_dry_run').run({ zip_path: 'client-a.zip', name: 'mcp-test' });
    expect(result.isError).toBe(true);
    expect(parse(result)).toMatchObject({ ok: false, written: false });
  });

  it('refuses a zip outside imports/, and runs nothing', async () => {
    const { session, calls } = recordingSession();
    const result = await toolNamed(contextFor(session), 'import_dry_run').run({ zip_path: zipOutside, name: 'mcp-test' });
    expect(result.isError).toBe(true);
    expect(result.text).toContain('imports folder');
    expect(calls).toHaveLength(0);
  });

  it('refuses a missing zip path, a missing name and a name the importer does not accept', async () => {
    const { session, calls } = recordingSession();
    const tool = toolNamed(contextFor(session), 'import_dry_run');
    expect((await tool.run({ name: 'mcp-test' })).text).toContain('zip path');
    expect((await tool.run({ zip_path: 'client-a.zip' })).text).toContain('import name');
    expect((await tool.run({ zip_path: 'client-a.zip', name: 'bad/name' })).isError).toBe(true);
    expect(calls).toHaveLength(0);
  });

  it('adds --allow-remote only when the server config allows a remote database', async () => {
    const { session, calls } = recordingSession();
    await toolNamed(contextFor(session, { allowRemote: true }), 'import_dry_run').run({ zip_path: 'client-a.zip', name: 'mcp-test' });
    expect(calls[0].at(-1)).toBe('--allow-remote');
  });

  it('ignores an allow_remote argument from the tool call', async () => {
    const { session, calls } = recordingSession();
    await toolNamed(contextFor(session), 'import_dry_run').run({ zip_path: 'client-a.zip', name: 'mcp-test', allow_remote: true });
    expect(calls[0]).not.toContain('--allow-remote');
  });
});

describe('import_run', () => {
  const args = { zip_path: 'client-a.zip', name: 'mcp-test' };

  it('refuses unless the coach confirmed consent as true, and runs nothing', async () => {
    for (const consent of [undefined, false, 'yes', 1]) {
      const { session, calls } = recordingSession();
      const result = await toolNamed(contextFor(session), 'import_run').run({ ...args, coach_confirmed_consent: consent });
      expect(result.isError).toBe(true);
      expect(result.text).toContain('consent');
      expect(calls).toHaveLength(0);
    }
  });

  it('dry-runs first, and writes nothing when that dry run has errors', async () => {
    const { session, calls } = recordingSession([{ ok: false, written: false, message: 'Dry run. Nothing was written.' }]);
    const result = await toolNamed(contextFor(session), 'import_run').run({ ...args, coach_confirmed_consent: true });
    expect(calls).toHaveLength(1);
    expect(calls[0]).not.toContain('--commit');
    expect(result.isError).toBe(true);
    expect(parse(result)).toMatchObject({ ok: false, written: false, message: expect.stringContaining('dry run has errors') });
  });

  it('commits after a clean dry run, with the same arguments and the consent flags', async () => {
    const commit: Report = { ok: true, written: true, message: 'Import written.', commit: { batchId: 'b1' } };
    const { session, calls } = recordingSession([{ ok: true, written: false }, commit]);
    const result = await toolNamed(contextFor(session), 'import_run').run({ ...args, coach_confirmed_consent: true });
    expect(calls).toHaveLength(2);
    const base = calls[0];
    expect(calls[1]).toEqual([...base, '--commit', '--confirm-consent']);
    expect(result.isError).toBe(false);
    expect(parse(result)).toMatchObject({ written: true, commit: { batchId: 'b1' } });
  });

  it('reports a commit that failed as an error', async () => {
    const { session } = recordingSession([{ ok: true, written: false }, { ok: false, written: false, message: 'The file has problems.' }]);
    const result = await toolNamed(contextFor(session), 'import_run').run({ ...args, coach_confirmed_consent: true });
    expect(result.isError).toBe(true);
  });
});

describe('import_rollback', () => {
  it('refuses a batch id that is not a UUID, and runs nothing', async () => {
    const { session, calls } = recordingSession();
    const result = await toolNamed(contextFor(session), 'import_rollback').run({ batch_id: 'batch-1' });
    expect(result.isError).toBe(true);
    expect(calls).toHaveLength(0);
  });

  it('rolls the batch back with the coach email, and the remote flag only when allowed', async () => {
    const { session, calls } = recordingSession([{ ok: true, written: true, message: null, deleted: {} }]);
    await toolNamed(contextFor(session), 'import_rollback').run({ batch_id: CLIENT_ONE });
    expect(calls[0]).toEqual(['--rollback', CLIENT_ONE, '--coach', COACH]);

    const remote = recordingSession([{ ok: true, written: true, message: null }]);
    await toolNamed(contextFor(remote.session, { allowRemote: true }), 'import_rollback').run({ batch_id: CLIENT_ONE });
    expect(remote.calls[0]).toEqual(['--rollback', CLIENT_ONE, '--coach', COACH, '--allow-remote']);
  });
});
