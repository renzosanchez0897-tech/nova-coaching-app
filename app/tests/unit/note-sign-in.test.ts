import { beforeEach, describe, expect, it, vi } from 'vitest';

// Noting a coach's sign-in for the separate watchman. It must never get in the way of signing in.

const state = vi.hoisted(() => ({
  jar: new Map<string, string>(),
  options: {} as Record<string, unknown>,
  headers: new Map<string, string>(),
  calls: [] as { name: string; args: Record<string, string | null> }[],
  answer: { data: true as unknown, error: null as { message: string } | null },
  signInError: null as { code: string } | null,
  explode: false,
}));

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (state.jar.has(name) ? { value: state.jar.get(name) } : undefined),
    set: (name: string, value: string, options: Record<string, unknown>) => {
      state.jar.set(name, value);
      state.options[name] = options;
    },
  }),
  headers: async () => ({ get: (name: string) => state.headers.get(name) ?? null }),
}));
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { signInWithPassword: async () => ({ error: state.signInError }) },
    rpc: async (name: string, args: Record<string, string | null>) => {
      if (state.explode) throw new Error('network');
      state.calls.push({ name, args });
      return state.answer;
    },
  }),
}));

import { signIn, signInAsClient } from '@/app/_actions/auth';

const form = () => {
  const data = new FormData();
  data.set('email', 'coach@example.test');
  data.set('password', 'a-long-password');
  return data;
};

beforeEach(() => {
  state.jar.clear();
  state.options = {};
  state.headers = new Map([
    ['user-agent', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'],
    ['x-vercel-ip-city', 'Miami'],
    ['x-vercel-ip-country', 'US'],
  ]);
  state.calls = [];
  state.answer = { data: true, error: null };
  state.signInError = null;
  state.explode = false;
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('noting a sign-in', () => {
  it.each([
    ['the coach form', signIn],
    ['the client form, without a code', signInAsClient],
  ])('%s', async (_name, action) => {
    await expect(action(null, form())).rejects.toThrow('redirect /');
    expect(state.calls).toEqual([
      { name: 'record_coach_sign_in', args: { p_device_mark: expect.stringMatching(/^[0-9a-f]{64}$/), p_device: 'Chrome on Mac', p_place: 'Miami, United States' } },
    ]);
  });

  it('the same browser gives the same mark next time, and the cookie never holds the mark itself', async () => {
    await expect(signIn(null, form())).rejects.toThrow('redirect');
    const cookie = state.jar.get('nova_device')!;
    expect(state.options.nova_device).toMatchObject({ httpOnly: true, sameSite: 'lax', path: '/' });
    await expect(signIn(null, form())).rejects.toThrow('redirect');
    expect(state.calls[1].args.p_device_mark).toBe(state.calls[0].args.p_device_mark);
    expect(state.calls[0].args.p_device_mark).not.toContain(cookie);
    state.jar.delete('nova_device');
    await expect(signIn(null, form())).rejects.toThrow('redirect');
    expect(state.calls[2].args.p_device_mark).not.toBe(state.calls[0].args.p_device_mark);
  });

  it('a client gets no device cookie', async () => {
    state.answer = { data: false, error: null };
    await expect(signInAsClient(null, form())).rejects.toThrow('redirect');
    expect(state.jar.has('nova_device')).toBe(false);
  });

  it('a wrong password is not noted', async () => {
    state.signInError = { code: 'invalid_credentials' };
    expect(await signIn(null, form())).toMatchObject({ error: 'Email or password is not right.' });
    expect(state.calls).toEqual([]);
  });

  it('a failure to note it never stops the sign-in', async () => {
    state.answer = { data: null, error: { message: 'down' } };
    await expect(signIn(null, form())).rejects.toThrow('redirect /');
    state.explode = true;
    await expect(signIn(null, form())).rejects.toThrow('redirect /');
  });
});
