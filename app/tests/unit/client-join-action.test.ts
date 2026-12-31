import { beforeEach, describe, expect, it, vi } from 'vitest';

// Joining a coach with a code: what the person is told when the code does not fit their email.

const state = vi.hoisted(() => ({ joinResult: 'ok', signedOut: 0, joins: 0 }));

vi.mock('next/headers', () => ({ cookies: async () => ({ set: () => undefined }) }));
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
}));
vi.mock('@/lib/request-origin', () => ({ requestOrigin: async () => 'http://localhost' }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      signUp: async () => ({ data: { user: { identities: [{}] }, session: {} }, error: null }),
      signInWithPassword: async () => ({ error: null }),
      signOut: async () => {
        state.signedOut += 1;
      },
    },
    rpc: async () => {
      state.joins += 1;
      return { data: state.joinResult, error: null };
    },
  }),
}));

import { signInAsClient } from '@/app/_actions/auth';

function form(): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries({ email: 'Ana@Example.test', password: 'a-long-password', name: 'Ana Lopez', code: 'abcd2345' })) data.set(key, value);
  return data;
}

beforeEach(() => {
  state.joinResult = 'ok';
  state.signedOut = 0;
  state.joins = 0;
});

describe('joining with a code', () => {
  it('a code for a different email is refused on the email box, and the person is signed out', async () => {
    state.joinResult = 'wrong_email';
    const result = await signInAsClient(null, form());
    expect(result).toMatchObject({
      fieldErrors: { email: 'This join code is for a different email. Use the email your coach has for you, or ask your coach to check it.' },
      values: { email: 'ana@example.test', code: 'ABCD2345', name: 'Ana Lopez' },
    });
    expect(result).not.toHaveProperty('fieldErrors.code');
    expect(state.signedOut).toBe(1);
  });

  it('a wrong code is still refused on the code box', async () => {
    state.joinResult = 'invalid';
    expect(await signInAsClient(null, form())).toMatchObject({ fieldErrors: { code: 'That code does not work. Use the one in your newest invite, or ask your coach for a new code.' } });
    expect(state.signedOut).toBe(1);
  });

  it('the right code and email open the client app', async () => {
    await expect(signInAsClient(null, form())).rejects.toThrow('redirect /app/home');
    expect(state.joins).toBe(1);
    expect(state.signedOut).toBe(0);
  });
});
