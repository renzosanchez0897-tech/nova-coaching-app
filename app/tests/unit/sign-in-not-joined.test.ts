import { beforeEach, describe, expect, it, vi } from 'vitest';

// A client whose join code did not work still has a login, but no coach. Signing in without the code must not end on
// "not linked": the form asks for the code instead, and the login is signed out again.

const state = vi.hoisted(() => ({
  memberships: [] as unknown[],
  clients: [] as unknown[],
  readError: null as { message: string } | null,
  noUser: false,
  signedOut: 0,
  noted: 0,
}));

vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined, set: () => undefined }),
  headers: async () => ({ get: () => null }),
}));
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
}));
vi.mock('@/lib/security/note-sign-in', () => ({
  noteCoachSignIn: async () => {
    state.noted += 1;
  },
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      signInWithPassword: async () => ({ data: state.noUser ? {} : { user: { id: 'user-1' } }, error: null }),
      signOut: async () => {
        state.signedOut += 1;
      },
    },
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          limit: async () => ({ data: table === 'memberships' ? state.memberships : state.clients, error: state.readError }),
        }),
      }),
    }),
  }),
}));

import { signInAsClient } from '@/app/_actions/auth';

const NOT_JOINED_YET =
  'This login is not joined to your coach yet. Enter your name and the join code from your newest invite email, with the same email and password.';

function form(): FormData {
  const data = new FormData();
  data.set('email', 'Sam@Example.test');
  data.set('password', 'a-long-password');
  return data;
}

beforeEach(() => {
  state.memberships = [];
  state.clients = [];
  state.readError = null;
  state.noUser = false;
  state.signedOut = 0;
  state.noted = 0;
});

describe('signing in as a client without a code', () => {
  it('a login that never joined is asked for the code, signed out, and the code from the link is not overwritten', async () => {
    const result = await signInAsClient(null, form());
    expect(result).toEqual({ fieldErrors: { code: NOT_JOINED_YET }, values: { email: 'sam@example.test', name: '' } });
    expect(result?.values).not.toHaveProperty('code');
    expect(state.signedOut).toBe(1);
    expect(state.noted).toBe(0);
  });

  it('a joined client goes on into the app', async () => {
    state.clients = [{ id: 'client-1' }];
    await expect(signInAsClient(null, form())).rejects.toThrow('redirect /');
    expect(state.signedOut).toBe(0);
    expect(state.noted).toBe(1);
  });

  it('a coach on the client form goes on too', async () => {
    state.memberships = [{ user_id: 'user-1' }];
    await expect(signInAsClient(null, form())).rejects.toThrow('redirect /');
    expect(state.signedOut).toBe(0);
  });

  it('when the rows cannot be read, the sign-in goes on and the home page decides, as before', async () => {
    state.readError = { message: 'network' };
    await expect(signInAsClient(null, form())).rejects.toThrow('redirect /');
    expect(state.signedOut).toBe(0);
  });

  it('when the sign-in gives no user, it goes on as before', async () => {
    state.noUser = true;
    await expect(signInAsClient(null, form())).rejects.toThrow('redirect /');
    expect(state.signedOut).toBe(0);
  });
});
