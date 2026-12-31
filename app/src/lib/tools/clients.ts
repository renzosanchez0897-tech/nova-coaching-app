import { localIsoDate } from '@/lib/dates';
import { clientReads } from '@/lib/clients/reads';
import { clientSummary, loadGoals, loadInstructions, loadNotes, type ClientSummary, type GoalRecord, type NoteRecord } from '@/lib/clients/workspace';
import { schema } from './schema';
import type { ToolDef } from './types';

// Client tools. They read through the coach's session, so the database's row rules keep them to this account.

export const listClients: ToolDef<Record<string, never>, { clients: Awaited<ReturnType<ReturnType<typeof clientReads>['listClients']>> }> = {
  name: 'list_clients',
  title: 'List clients',
  description:
    'List the clients of this coaching account, with status, phase and check-in settings. Use it to find a client id before calling other client tools. Read only; includes imported clients.',
  domain: 'clients',
  effect: 'read',
  roles: ['owner', 'coach'],
  input: schema.object<Record<string, never>>({}),
  async run(ctx) {
    return { clients: await clientReads(ctx.supabase).listClients() };
  },
};

export const getClient: ToolDef<
  { client_id: string },
  { client: Awaited<ReturnType<ReturnType<typeof clientReads>['getClient']>> }
> = {
  name: 'get_client',
  title: 'Get a client',
  description:
    'Get one client: status, phase, check-in settings, and the counts of their imported history (check-ins, intakes, photos, programs, meal plans and weight measurements). Returns null when the id is not a client of this account. Read only.',
  domain: 'clients',
  effect: 'read',
  roles: ['owner', 'coach'],
  input: schema.object<{ client_id: string }>({
    client_id: schema.uuid({ description: 'The client id, a UUID from list_clients.' }),
  }),
  async run(ctx, input) {
    return { client: await clientReads(ctx.supabase).getClient(input.client_id) };
  },
};

const clientIdInput = schema.object<{ client_id: string }>({
  client_id: schema.uuid({ description: 'The client id, a UUID from list_clients.' }),
});

export const getClientSummary: ToolDef<{ client_id: string }, { summary: ClientSummary | null }> = {
  name: 'get_client_summary',
  title: 'Get a client summary',
  description:
    'The overview of one client: their check-in state (on time, due today, overdue, no check-in yet, or no schedule), the next check-in date, the check-in rate over the last twelve weeks, the last check-in date, and goal counts. Returns null when the id is not a client of this account. Read only.',
  domain: 'clients',
  effect: 'read',
  roles: ['owner', 'coach'],
  input: clientIdInput,
  async run(ctx, input) {
    return { summary: await clientSummary(ctx.supabase, input.client_id, localIsoDate()) };
  },
};

export const listGoals: ToolDef<{ client_id: string }, { goals: GoalRecord[] }> = {
  name: 'list_goals',
  title: 'List goals',
  description:
    'The goals of one client, oldest first, with their status (open, done or dropped), target and due date. Read only.',
  domain: 'clients',
  effect: 'read',
  roles: ['owner', 'coach'],
  input: clientIdInput,
  async run(ctx, input) {
    return { goals: await loadGoals(ctx.supabase, input.client_id) };
  },
};

export const getClientNotes: ToolDef<{ client_id: string }, { notes: NoteRecord[] }> = {
  name: 'get_client_notes',
  title: 'Get client notes',
  description:
    'The coach notes about one client: pinned notes first, then the newest by the day they are for. Each note has its body, the day, its tags and whether it is pinned. Coach only, never shown to the client. Read only.',
  domain: 'clients',
  effect: 'read',
  roles: ['owner', 'coach'],
  input: clientIdInput,
  async run(ctx, input) {
    return { notes: await loadNotes(ctx.supabase, input.client_id) };
  },
};

export const getInstructions: ToolDef<{ client_id: string }, { instructions: { body: string; updated_at: string } | null }> = {
  name: 'get_instructions',
  title: 'Get client instructions',
  description:
    'The instructions document for one client, the text the client sees in their app, with when it was last changed. Null when none has been written. Read only.',
  domain: 'clients',
  effect: 'read',
  roles: ['owner', 'coach'],
  input: clientIdInput,
  async run(ctx, input) {
    return { instructions: await loadInstructions(ctx.supabase, input.client_id) };
  },
};
