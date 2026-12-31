import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// The server as Claude Desktop runs it: a child process, messages on stdin, replies on stdout. Nothing else may reach
// stdout. Both cases below stop before any network call, so they run offline.

const SERVER = path.resolve(process.cwd(), 'mcp', 'server.mjs');
const INITIALIZE = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } };
const INITIALIZED = { jsonrpc: '2.0', method: 'notifications/initialized' };
const LIST = { jsonrpc: '2.0', id: 2, method: 'tools/list' };
const RUN = {
  jsonrpc: '2.0',
  id: 3,
  method: 'tools/call',
  params: { name: 'import_run', arguments: { zip_path: 'client-a.zip', name: 'stdio', coach_confirmed_consent: true } },
};

function talk(messages: unknown[], env: NodeJS.ProcessEnv): { status: number | null; lines: Record<string, unknown>[]; stderr: string } {
  const input = messages.map((message) => JSON.stringify(message)).join('\n') + '\n';
  const result = spawnSync(process.execPath, [SERVER], { input, env, encoding: 'utf8', timeout: 90_000 });
  const lines = result.stdout
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as Record<string, unknown>);
  return { status: result.status, lines, stderr: result.stderr };
}

// No Supabase or coach settings at all.
const BARE: NodeJS.ProcessEnv = { NODE_ENV: 'test', PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '' };

describe('the server over stdio', () => {
  it('answers the handshake and the tool list, and refuses a run when the config is missing', () => {
    const { status, lines } = talk([INITIALIZE, INITIALIZED, LIST, RUN], BARE);
    expect(status).toBe(0);
    expect(lines).toHaveLength(3);
    expect(lines[0]).toMatchObject({ id: 1, result: { serverInfo: { name: 'coaching-platform' } } });
    const names = (lines[1].result as { tools: { name: string }[] }).tools.map((tool) => tool.name);
    expect(names).toEqual(['list_clients', 'get_client', 'import_dry_run', 'import_run', 'import_rollback']);
    expect(lines[2]).toMatchObject({ id: 3, result: { isError: true } });
    expect(JSON.stringify(lines[2])).toContain('NEXT_PUBLIC_SUPABASE_URL');
  });

  it('refuses a remote database without MCP_ALLOW_REMOTE, and never sends a request to it', () => {
    const env: NodeJS.ProcessEnv = {
      ...BARE,
      NEXT_PUBLIC_SUPABASE_URL: 'https://project.example.supabase.co',
      NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon-key-test',
      MCP_COACH_EMAIL: 'coach@example.test',
      MCP_COACH_PASSWORD: 'a-test-password-not-real',
    };
    const { status, lines } = talk([RUN], env);
    expect(status).toBe(0);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ id: 3, result: { isError: true } });
    expect(JSON.stringify(lines[0])).toContain('not local');
    expect(JSON.stringify(lines[0])).not.toContain('a-test-password-not-real');
  });
});
