import type { SupabaseClient } from '@supabase/supabase-js';
import type { Schema } from './schema';

// The tool registry's types. One definition serves the web pages, the in-app assistant (later) and MCP.

export type ToolEffect = 'read' | 'write' | 'send' | 'destructive';
export type ToolRole = 'owner' | 'coach';
export type ToolActor = 'user' | 'assistant' | `mcp:${string}` | `automation:${string}`;

export const TOOL_DOMAINS = [
  'clients',
  'check_ins',
  'daily_log',
  'scoring',
  'programming',
  'messaging',
  'calendar',
  'dashboard',
  'labs',
  'memory',
  'automations',
  'library',
  'league',
  'settings',
  'help',
] as const;
export type ToolDomain = (typeof TOOL_DOMAINS)[number];

// Domains that are out of scope for this app (blueprint Part F). A tool in one of these is refused at registration.
export const EXCLUDED_DOMAINS: readonly string[] = [];

export type ToolContext = {
  // Signed in as the acting coach, so the database's row rules apply to every query a tool makes.
  supabase: SupabaseClient;
  accountId: string;
  userId: string;
  role: ToolRole;
  actor: ToolActor;
  // The feature switches that are on for this account.
  features: readonly string[];
  // Writes one audit row for the tool that ran. Called by the registry after a successful non-read tool.
  audit(action: string, subject: string | null): Promise<void>;
};

export type ToolDef<I, O> = {
  name: string;
  title: string;
  // Written for an AI reader: when to use the tool, what it returns and what it changes.
  description: string;
  domain: ToolDomain;
  effect: ToolEffect;
  roles: readonly ToolRole[];
  feature?: string;
  input: Schema<I>;
  run(ctx: ToolContext, input: I): Promise<O>;
  // The client or other record a write is about, for its audit row. Null when the write is about none.
  subjectOf?(input: I): string | null;
};

export type ToolFailureCode =
  | 'unknown_tool'
  | 'forbidden'
  | 'feature_off'
  | 'invalid_input'
  | 'confirmation_required'
  | 'not_found'
  | 'failed';

export type ToolOutcome<O> = { ok: true; value: O } | { ok: false; code: ToolFailureCode; message: string };

// A tool throws this to refuse with a message the coach can read, such as "That goal could not be found." Any other error
// gives the registry's fixed message, so database text never reaches the screen.
export class ToolRefusal extends Error {
  readonly code: ToolFailureCode;

  constructor(code: ToolFailureCode, message: string) {
    super(message);
    this.code = code;
  }
}

export function refuse(code: ToolFailureCode, message: string): never {
  throw new ToolRefusal(code, message);
}
