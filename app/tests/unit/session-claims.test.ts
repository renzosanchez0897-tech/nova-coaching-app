import { beforeEach, describe, expect, it, vi } from 'vitest';

// Who is signed in now comes from the sign-in token, checked in the app (getClaims), not from a call to the auth server
// on every page. The coach and client lookups run at the same time.

const state = vi.hoisted(() => ({
  claims: { data: { claims: { sub: 'user-1', email: 'ana@example.com', user_metadata: { display_name: 'Ana Souza' } } }, error: null } as {
    data: { claims: Record<string, unknown> } | null;
    error: { name: string; message: string } | null;
  },
  membership: null as { account_id: string; role: string } | null,
  client: null as { id: string; account_id: string } | null,
  getUserCalls: 0,
  tables: [] as string[],
  // The client a coach is looking at in Client view, and what the coach's own read of that client gives back.
  viewed: null as string | null,
  viewedClient: null as { id: string; name: string; user_id: string | null } | null,
  filters: [] as unknown[][],
}));

vi.mock('react', async (importOriginal) => ({ ...(await importOriginal<typeof import('react')>()), cache: <T>(fn: T) => fn }));
vi.mock('next/navigation', () => ({
  redirect: (to: string) => { throw new Error(`redirect:${to}`); },
  notFound: () => { throw new Error('not found'); },
}));
vi.mock('@/lib/client-view/request', () => ({ viewedClientId: async () => state.viewed }));

function query(table: string) {
  state.tables.push(table);
  const chain = {
    select: () => chain,
    eq: (column: string, value: unknown) => {
      state.filters.push([table, column, value]);
      return chain;
    },
    maybeSingle: async () => ({
      data: table === 'memberships' ? state.membership : table === 'clients' ? (state.viewed && state.membership ? state.viewedClient : state.client) : null,
      error: null,
    }),
  };
  return chain;
}

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      getClaims: async () => state.claims,
      getUser: async () => {
        state.getUserCalls += 1;
        return { data: { user: null }, error: null };
      },
    },
    from: (table: string) => query(table),
  }),
}));

import { getSignedInClaims, getViewer, requireClient } from '@/lib/session';

beforeEach(() => {
  state.claims = { data: { claims: { sub: 'user-1', email: 'ana@example.com', user_metadata: { display_name: 'Ana Souza' } } }, error: null };
  state.membership = null;
  state.client = null;
  state.getUserCalls = 0;
  state.tables = [];
  state.viewed = null;
  state.viewedClient = null;
  state.filters = [];
});

describe('getSignedInClaims', () => {
  it('reads the user from the checked token, without calling the auth server', async () => {
    expect(await getSignedInClaims()).toEqual({ userId: 'user-1', email: 'ana@example.com', metadata: { display_name: 'Ana Souza' } });
    expect(state.getUserCalls).toBe(0);
  });

  it('is nobody when there is no session or the token is not valid', async () => {
    state.claims = { data: null, error: null };
    expect(await getSignedInClaims()).toBeNull();
    state.claims = { data: null, error: { name: 'AuthInvalidJwtError', message: 'Invalid JWT signature' } };
    expect(await getSignedInClaims()).toBeNull();
  });

  it('throws on a network failure instead of signing the person out', async () => {
    state.claims = { data: null, error: { name: 'AuthRetryableFetchError', message: 'fetch failed' } };
    await expect(getSignedInClaims()).rejects.toMatchObject({ name: 'AuthRetryableFetchError' });
  });
});

describe('getViewer', () => {
  it('finds a client, asking for both roles at once', async () => {
    state.client = { id: 'client-1', account_id: 'account-1' };
    expect(await getViewer()).toEqual({ role: 'client', userId: 'user-1', clientId: 'client-1', accountId: 'account-1' });
    expect(state.tables.sort()).toEqual(['clients', 'memberships']);
  });

  it('prefers the coach membership', async () => {
    state.membership = { account_id: 'account-9', role: 'owner' };
    state.client = { id: 'client-1', account_id: 'account-1' };
    expect(await getViewer()).toEqual({ role: 'coach', userId: 'user-1', accountId: 'account-9', isOwner: true });
  });

  it('sends someone signed out to the sign-in page', async () => {
    state.claims = { data: null, error: null };
    await expect(requireClient()).rejects.toThrow('redirect:/sign-in');
  });
});

describe('Client view', () => {
  const coach = { account_id: 'account-1', role: 'owner' };

  it('gives a coach the pages of one client of their own account', async () => {
    state.membership = coach;
    state.viewed = 'client-9';
    state.viewedClient = { id: 'client-9', name: 'Ana Souza', user_id: null };
    expect(await requireClient()).toEqual({ role: 'client', userId: '', clientId: 'client-9', accountId: 'account-1', clientView: { name: 'Ana Souza' } });
    expect(state.filters).toContainEqual(['clients', 'id', 'client-9']);
    expect(state.filters).toContainEqual(['clients', 'account_id', 'account-1']);
  });

  it('shows nothing of a client the coach does not have', async () => {
    state.membership = coach;
    state.viewed = 'client-of-another-coach';
    await expect(requireClient()).rejects.toThrow('not found');
  });

  it('sends a client away, also from their own page', async () => {
    state.client = { id: 'client-9', account_id: 'account-1' };
    state.viewed = 'client-9';
    await expect(requireClient()).rejects.toThrow('redirect:/');
  });

  it('sends someone signed out to the sign-in page', async () => {
    state.claims = { data: null, error: null };
    state.viewed = 'client-9';
    await expect(requireClient()).rejects.toThrow('redirect:/sign-in');
  });
});
