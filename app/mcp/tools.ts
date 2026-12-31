import { registry } from '@/lib/tools/index';
import type { ToolOutcome } from '@/lib/tools/types';
import { localIsoDate } from '@/lib/dates';
import { sourceProblem } from '@/lib/import/source';
import { isUuid } from '@/lib/input';
import { zipInImports } from './guards';
import type { ToolDefinition, ToolResult } from './protocol';
import type { Opener, Session } from './session';

// The five tools. Each one calls the same import command line as npm run import, with fixed arguments. The coach's
// email and the remote flag come from the server's config, never from a tool argument, so a tool call cannot turn them on.

export type McpContext = {
  coachEmail: string;
  importsDir: string;
  allowRemote: boolean;
  open: Opener;
  // The date the plan is made against. Tests set it; the server uses today's local date.
  today?: () => string;
};

type Args = Record<string, unknown>;
type Run = (session: Session, args: Args) => Promise<ToolResult>;

const json = (value: unknown, isError = false): ToolResult => ({ text: JSON.stringify(value, null, 2), isError });

const fromRegistry = (outcome: ToolOutcome<unknown>): ToolResult => (outcome.ok ? json(outcome.value) : refused(outcome.message));

const refused = (message: string): ToolResult => json({ ok: false, written: false, message }, true);

function textArg(args: Args, key: string): string | null {
  const value = args[key];
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

// Opens the session before the tool runs, so a missing config, the remote rule or a failed sign-in ends the call here.
function withSession(ctx: McpContext, run: Run): (args: Args) => Promise<ToolResult> {
  return async (args) => {
    const opened = await ctx.open();
    if (!opened.ok) return refused(opened.message);
    return run(opened.session, args);
  };
}

function defineTool(name: string, description: string, inputSchema: Record<string, unknown>, run: (args: Args) => Promise<ToolResult>): ToolDefinition {
  return { name, description, inputSchema, run };
}

// The import arguments shared by the dry run and the run: the zip inside imports/, the name, the coach and the date.
async function importArgv(ctx: McpContext, args: Args, today: string): Promise<{ ok: true; argv: string[] } | { ok: false; message: string }> {
  const zipPath = textArg(args, 'zip_path');
  const name = textArg(args, 'name');
  if (zipPath === null) return { ok: false, message: 'Give the zip path inside the imports folder.' };
  if (name === null) return { ok: false, message: 'Give the import name.' };
  const nameProblem = sourceProblem(name);
  if (nameProblem !== null) return { ok: false, message: nameProblem };
  const zip = await zipInImports(zipPath, ctx.importsDir);
  if (!zip.ok) return zip;
  const remote = ctx.allowRemote ? ['--allow-remote'] : [];
  return { ok: true, argv: [zip.path, '--name', name, '--coach', ctx.coachEmail, '--today', today, ...remote] };
}

export function mcpTools(ctx: McpContext): ToolDefinition[] {
  const today = () => (ctx.today ? ctx.today() : localIsoDate());
  const zipProperty = { type: 'string', description: 'A .zip file inside the imports folder, by its name or its path.' };
  const nameProperty = { type: 'string', description: 'The import name, shown on the batch. Letters, numbers, spaces and dashes.' };

  return [
    defineTool(
      'list_clients',
      registry.get('list_clients')?.description ?? '',
      registry.get('list_clients')?.input.jsonSchema() ?? {},
      withSession(ctx, async (session) => fromRegistry(await registry.run('list_clients', await session.toolContext(), {}))),
    ),

    defineTool(
      'get_client',
      registry.get('get_client')?.description ?? '',
      registry.get('get_client')?.input.jsonSchema() ?? {},
      withSession(ctx, async (session, args) => {
        const outcome = await registry.run('get_client', await session.toolContext(), { client_id: textArg(args, 'client_id') ?? '' });
        if (!outcome.ok) return refused(outcome.message);
        const value = outcome.value as { client: unknown };
        if (value.client === null) return refused('That client could not be found.');
        return json(value);
      }),
    ),

    defineTool(
      'import_dry_run',
      'Plan an import from a .zip inside the imports folder. Writes nothing. Returns the counts, the errors and the warnings.',
      { type: 'object', properties: { zip_path: zipProperty, name: nameProperty }, required: ['zip_path', 'name'], additionalProperties: false },
      withSession(ctx, async (session, args) => {
        const request = await importArgv(ctx, args, today());
        if (!request.ok) return refused(request.message);
        const report = await session.runCli(request.argv);
        return json(report, report.ok !== true);
      }),
    ),

    defineTool(
      'import_run',
      'Run an import from a .zip inside the imports folder. Only the coach can allow it, in this chat: coach_confirmed_consent must be true. The same zip is dry-run first, and nothing is written when that dry run has errors. The apply step records when the consent was confirmed.',
      {
        type: 'object',
        properties: {
          zip_path: zipProperty,
          name: nameProperty,
          coach_confirmed_consent: { type: 'boolean', description: 'True only when the coach has confirmed consent in this chat.' },
        },
        required: ['zip_path', 'name', 'coach_confirmed_consent'],
        additionalProperties: false,
      },
      withSession(ctx, async (session, args) => {
        if (args.coach_confirmed_consent !== true) {
          return refused('The coach has to confirm consent in this chat before an import runs. Nothing was written.');
        }
        const request = await importArgv(ctx, args, today());
        if (!request.ok) return refused(request.message);
        const dry = await session.runCli(request.argv);
        if (dry.ok !== true) {
          return json({ ...dry, ok: false, written: false, message: 'The dry run has errors. Nothing was written. Fix the file and run again.' }, true);
        }
        const commit = await session.runCli([...request.argv, '--commit', '--confirm-consent']);
        return json(commit, commit.ok !== true);
      }),
    ),

    defineTool(
      'import_rollback',
      'Remove one import batch: the rows it created and its photos. Rows that the batch only updated are left alone.',
      {
        type: 'object',
        properties: { batch_id: { type: 'string', description: 'The batch id, a UUID, from the import report.' } },
        required: ['batch_id'],
        additionalProperties: false,
      },
      withSession(ctx, async (session, args) => {
        const batch = textArg(args, 'batch_id');
        if (batch === null || !isUuid(batch)) return refused('Give the batch id, a UUID.');
        const remote = ctx.allowRemote ? ['--allow-remote'] : [];
        const report = await session.runCli(['--rollback', batch, '--coach', ctx.coachEmail, ...remote]);
        return json(report, report.ok !== true);
      }),
    ),
  ];
}
