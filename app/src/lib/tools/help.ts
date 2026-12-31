import { clientReads } from '@/lib/clients/reads';
import { searchPages } from '@/lib/nav';
import { schema } from './schema';
import type { ToolDef } from './types';

// Search across the app's pages and this account's client names. Used by the ⌘K search and by assistants.

export const searchApp: ToolDef<
  { query: string },
  { pages: Array<{ href: string; label: string }>; clients: Array<{ id: string; name: string }> }
> = {
  name: 'search_app',
  title: 'Search the app',
  description:
    'Search this coaching app: the pages by name, and this account’s clients by name. Use it to find where something lives or which client a name refers to. Read only.',
  domain: 'help',
  effect: 'read',
  roles: ['owner', 'coach'],
  input: schema.object<{ query: string }>({
    query: schema.string({ min: 1, max: 80, description: 'What to look for: a page name or a client name.' }),
  }),
  async run(ctx, input) {
    const needle = input.query.toLowerCase();
    const clients = (await clientReads(ctx.supabase).listClients())
      .filter((client) => client.name.toLowerCase().includes(needle))
      .slice(0, 10)
      .map((client) => ({ id: client.id, name: client.name }));
    return { pages: searchPages(input.query), clients };
  },
};
