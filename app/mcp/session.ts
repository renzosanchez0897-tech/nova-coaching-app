import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { isLocalDatabaseUrl, runCli, type CliDeps } from '@/lib/import/cli';
import { supabaseImportReader, supabaseRpc } from '@/lib/import/supabase';
import { CLIENT_MEDIA_BUCKET } from '@/lib/media/storage';
import { fetchPut, supabaseMediaStorage } from '@/lib/media/supabase';
import { buildToolContext } from '@/lib/tools/context';
import type { ToolContext } from '@/lib/tools/types';
import { clientReads, type ClientReads } from './reads';

// The connection for the MCP server. It signs the coach in with the email and password from its own config, so every
// query runs under the coach's session and RLS applies as it does on the pages. Nothing is written to a file, and no
// value from the config is put in a message.

export type Report = { ok?: boolean; message?: string | null } & Record<string, unknown>;

export type Session = {
  // Runs the import command line with these arguments and returns its one JSON report.
  runCli(argv: string[]): Promise<Report>;
  reads: ClientReads;
  // The context the registry's tools run with: the coach's id, role and the account's feature switches.
  toolContext(): Promise<ToolContext>;
};

export type OpenResult = { ok: true; session: Session } | { ok: false; message: string };

export type Opener = () => Promise<OpenResult>;

export type SessionConfig = {
  url: string;
  anonKey: string;
  email: string;
  password: string;
  allowRemote: boolean;
};

export type MakeClient = (url: string, anonKey: string) => SupabaseClient;

export const REMOTE_REFUSAL = 'The database is not local. The MCP server runs against the local development database only. Nothing was run.';

// Sessions live in memory only: the server signs in again after a restart, and nothing is saved to disk.
export const defaultMakeClient: MakeClient = (url, anonKey) =>
  createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: true, detectSessionInUrl: false } });

// The owner's id, active membership and role, from the signed-in session. Same rule as the import CLI.
export type CoachViewer = { email: string | null; userId: string; accountId: string; role: string };

async function coachViewer(supabase: SupabaseClient): Promise<CoachViewer | null> {
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) return null;
  const { data, error } = await supabase
    .from('memberships')
    .select('account_id, role')
    .eq('user_id', userData.user.id)
    .eq('status', 'active')
    .maybeSingle();
  if (error || !data) return null;
  return {
    email: userData.user.email ?? null,
    userId: userData.user.id,
    accountId: String(data.account_id),
    role: String(data.role),
  };
}

function buildSession(config: SessionConfig, supabase: SupabaseClient, viewer: CoachViewer): Session {
  const deps: CliDeps = {
    databaseUrl: config.url,
    viewer: () => coachViewer(supabase),
    reader: (accountId) => supabaseImportReader(supabase, accountId),
    rpc: supabaseRpc(supabase),
    storage: supabaseMediaStorage(supabase, CLIENT_MEDIA_BUCKET),
    put: fetchPut,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  };
  return {
    reads: clientReads(supabase),
    toolContext: () =>
      buildToolContext({
        supabase,
        accountId: viewer.accountId,
        userId: viewer.userId,
        isOwner: viewer.role === 'owner',
        actor: 'mcp:local',
      }),
    async runCli(argv) {
      const lines: string[] = [];
      await runCli(argv, deps, { line: (text) => lines.push(text) });
      try {
        return JSON.parse(lines[0] ?? '') as Report;
      } catch {
        return { ok: false, message: 'The import stopped unexpectedly. Nothing else was done.' };
      }
    },
  };
}

// The session is opened on the first tool call and kept. A failed sign-in is tried again on the next call.
export function openSession(config: SessionConfig, makeClient: MakeClient): Opener {
  let open: Session | null = null;
  return async () => {
    if (open) return { ok: true, session: open };
    if (!config.url || !config.anonKey) {
      return { ok: false, message: 'The MCP config is missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY. Nothing was run.' };
    }
    if (!config.email || !config.password) {
      return { ok: false, message: 'The MCP config is missing MCP_COACH_EMAIL or MCP_COACH_PASSWORD. Nothing was run.' };
    }
    if (!isLocalDatabaseUrl(config.url) && !config.allowRemote) return { ok: false, message: REMOTE_REFUSAL };

    const supabase = makeClient(config.url, config.anonKey);
    const { error } = await supabase.auth.signInWithPassword({ email: config.email, password: config.password });
    if (error) {
      return { ok: false, message: 'Sign-in failed. Check MCP_COACH_EMAIL and MCP_COACH_PASSWORD in the MCP config. Nothing was run.' };
    }
    const viewer = await coachViewer(supabase);
    if (!viewer) return { ok: false, message: 'No active membership was found for this sign-in. Nothing was run.' };
    open = buildSession(config, supabase, viewer);
    return { ok: true, session: open };
  };
}
