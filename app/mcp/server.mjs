#!/usr/bin/env node
// The local MCP server for the coaching app. Claude Desktop starts it over stdio; app/mcp/README.md has the config.
// It signs in as the coach with the email and password in its own config, and works against the local development
// database only. Nothing is printed to stdout except the protocol. The config values never appear in a message.
import { registerHooks } from 'node:module';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { resolve as resolveTypeScript } from '../scripts/ts-resolver.mjs';

// The TypeScript import code loads with no build step, as in scripts/import.mjs.
registerHooks({ resolve: resolveTypeScript });

const { defaultMakeClient, openSession } = await import('./session.ts');
const { mcpTools } = await import('./tools.ts');
const { serveLines } = await import('./protocol.ts');

const config = {
  url: process.env.NEXT_PUBLIC_SUPABASE_URL ?? '',
  anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '',
  email: (process.env.MCP_COACH_EMAIL ?? '').trim(),
  password: process.env.MCP_COACH_PASSWORD ?? '',
  allowRemote: process.env.MCP_ALLOW_REMOTE === '1',
};

// The project's imports/ folder, next to app/. Client data stays there and is never in git.
const importsDir = fileURLToPath(new URL('../../imports', import.meta.url));

const tools = mcpTools({
  coachEmail: config.email,
  importsDir,
  allowRemote: config.allowRemote,
  open: openSession(config, defaultMakeClient),
});

await serveLines(
  createInterface({ input: process.stdin, crlfDelay: Infinity }),
  (line) => process.stdout.write(`${line}\n`),
  tools,
  { name: 'coaching-platform', version: '0.1.0' },
);

// The Supabase client refreshes its token on a timer, which would keep the process alive after stdin closes.
process.exit(0);
