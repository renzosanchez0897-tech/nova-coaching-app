import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

// With "Confirm email" on, a new client gets an email first. Opening its link finishes joining the coach, so the client does
// not have to type everything again.

const state = vi.hoisted(() => ({
  jar: new Map<string, string>(),
  options: {} as Record<string, Record<string, unknown>>,
  exchangeError: null as { message: string } | null,
  joinResult: 'ok' as string | null,
  joinError: null as { message: string } | null,
  session: null as unknown,
  calls: [] as unknown[][],
}));

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (state.jar.has(name) ? { value: state.jar.get(name) } : undefined),
    set: (name: string, value: string, options: Record<string, unknown>) => {
      state.jar.set(name, value);
      state.options[name] = options;
    },
    delete: (name: string) => state.jar.delete(name),
  }),
  headers: async () => ({ get: () => null }),
}));
vi.mock('@/lib/request-origin', () => ({ requestOrigin: async () => 'http://localhost' }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      signUp: async () => ({ data: { user: { identities: [{}] }, session: state.session }, error: null }),
      exchangeCodeForSession: async () => ({ error: state.exchangeError }),
      signOut: async () => {
        state.calls.push(['signOut']);
      },
    },
    rpc: async (name: string, args: unknown) => {
      if (name === 'record_coach_sign_in') return { data: false, error: null };
      state.calls.push([name, args]);
      return { data: state.joinResult, error: state.joinError };
    },
  }),
}));

import { signInAsClient } from '@/app/_actions/auth';
import { GET } from '@/app/auth/callback/route';

const signUp = () => {
  const data = new FormData();
  for (const [key, value] of Object.entries({ email: 'Ana@Example.test', password: 'a-long-password', name: 'Ana López', code: 'abcd2345' })) data.set(key, value);
  return signInAsClient(null, data);
};
const open = async (query: string) => {
  const response = await GET(new NextRequest(`http://localhost/auth/callback${query}`));
  return new URL(response.headers.get('location')!).pathname + new URL(response.headers.get('location')!).search;
};

beforeEach(() => {
  state.jar.clear();
  state.options = {};
  state.exchangeError = null;
  state.joinResult = 'ok';
  state.joinError = null;
  state.session = null;
  state.calls = [];
});

describe('a new client with "Confirm email" on', () => {
  it('is told which inbox to open, and nothing joins before that', async () => {
    expect(await signUp()).toMatchObject({ message: expect.stringContaining('ana@example.test') });
    expect(state.calls).toEqual([]);
    expect(state.options.nova_join).toMatchObject({ httpOnly: true, sameSite: 'lax', path: '/', maxAge: 86_400 });
  });

  it('joins and enters the app by opening the link, once', async () => {
    await signUp();
    expect(await open('?code=abc')).toBe('/app/home');
    expect(state.calls).toEqual([['join_with_code', { p_join_code: 'ABCD2345', p_display_name: 'Ana López' }]]);
    expect(state.jar.has('nova_join')).toBe(false);
  });

  it('opening it in another browser says the email is confirmed and what to do next', async () => {
    state.exchangeError = { message: 'code verifier missing' };
    expect(await open('?code=abc')).toBe('/sign-in?error=confirmed');
    expect(state.calls).toEqual([]);
  });

  it('an old or used link says so', async () => {
    expect(await open('')).toBe('/sign-in?error=confirm');
  });

  it.each([['wrong_email'], ['invalid'], ['rate_limited']])('a code answered with %s signs them out and says so', async (answer) => {
    await signUp();
    state.joinResult = answer;
    expect(await open('?code=abc')).toBe('/sign-in?error=join');
    expect(state.calls.at(-1)).toEqual(['signOut']);
  });

  it('a failure while joining is not shown as success', async () => {
    await signUp();
    state.joinResult = null;
    state.joinError = { message: 'down' };
    expect(await open('?code=abc')).toBe('/sign-in?error=join');
  });

  it('a changed cookie is ignored', async () => {
    state.jar.set('nova_join', 'not json');
    expect(await open('?code=abc')).toBe('/');
    state.jar.set('nova_join', JSON.stringify({ code: '<script>', name: 'x' }));
    expect(await open('?code=abc')).toBe('/');
    expect(state.calls).toEqual([]);
  });
});

describe('everyone else', () => {
  it('a coach invite still goes back to its page', async () => {
    expect(await open('?code=abc&next=%2Finvite%2Ftoken')).toBe('/invite/token');
    expect(state.calls).toEqual([]);
  });

  it('never leaves the site', async () => {
    expect(await open('?code=abc&next=https%3A%2F%2Fevil.example')).toBe('/');
  });
});
