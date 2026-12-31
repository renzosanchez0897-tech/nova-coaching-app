import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

// Forgot password: the sign-in page links to a page that emails a reset link. The link signs the person in and opens
// a page for the new password, which works only for a sign-in that came from such a link in the last hour.

const now = () => Math.floor(Date.now() / 1000);

const state = vi.hoisted(() => ({
  resetError: null as { status?: number; message: string } | null,
  resetArgs: null as unknown[] | null,
  claims: null as Record<string, unknown> | null,
  claimsError: null as { message: string } | null,
  updateError: null as { code?: string; message: string } | null,
  exchangeError: null as { message: string } | null,
  verifyError: null as { message: string } | null,
  pending: null as { code: string; name: string } | null,
  calls: [] as unknown[][],
}));

vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined, set: () => undefined, delete: () => undefined }),
  headers: async () => ({ get: () => null }),
}));
vi.mock('@/lib/request-origin', () => ({ requestOrigin: async () => 'https://nova.example' }));
vi.mock('@/lib/security/note-sign-in', () => ({
  noteCoachSignIn: async () => {
    state.calls.push(['noteCoachSignIn']);
  },
}));
vi.mock('@/lib/pending-join', () => ({
  rememberPendingJoin: async () => undefined,
  takePendingJoin: async () => state.pending,
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      resetPasswordForEmail: async (...args: unknown[]) => {
        state.calls.push(['resetPasswordForEmail']);
        state.resetArgs = args;
        return { data: {}, error: state.resetError };
      },
      getClaims: async () => ({ data: state.claims ? { claims: state.claims } : null, error: state.claimsError }),
      updateUser: async (args: unknown) => {
        state.calls.push(['updateUser', args]);
        return { data: {}, error: state.updateError };
      },
      signOut: async (args: unknown) => {
        state.calls.push(['signOut', args]);
        return { error: null };
      },
      exchangeCodeForSession: async (code: string) => {
        state.calls.push(['exchangeCodeForSession', code]);
        return { error: state.exchangeError };
      },
      verifyOtp: async (args: unknown) => {
        state.calls.push(['verifyOtp', args]);
        return { data: {}, error: state.verifyError };
      },
    },
    rpc: async (name: string, args: unknown) => {
      state.calls.push(['rpc', name, args]);
      return { data: 'ok', error: null };
    },
  }),
}));

import { requestPasswordReset, setNewPassword } from '@/app/_actions/auth';
import { GET as callback } from '@/app/auth/callback/route';
import { GET as confirm } from '@/app/auth/confirm/route';
import { newPasswordErrors, PASSWORD_MIN } from '@/lib/password';
import { RESET_WINDOW_SECONDS, resetRedirectUrl, signedInFromResetLink } from '@/lib/password-reset';

function form(values: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

async function landing(handler: (request: NextRequest) => Promise<Response>, url: string): Promise<string> {
  const response = await handler(new NextRequest(url));
  const location = new URL(response.headers.get('location')!);
  return location.pathname + location.search;
}

beforeEach(() => {
  state.resetError = null;
  state.resetArgs = null;
  state.claims = null;
  state.claimsError = null;
  state.updateError = null;
  state.exchangeError = null;
  state.verifyError = null;
  state.pending = null;
  state.calls = [];
});

describe('signedInFromResetLink', () => {
  it('accepts a recent sign-in from either kind of reset link', () => {
    expect(signedInFromResetLink([{ method: 'recovery', timestamp: now() - 60 }], now())).toBe(true);
    expect(signedInFromResetLink([{ method: 'otp', timestamp: now() - 60 }], now())).toBe(true);
  });

  it('refuses a password sign-in, an old link, and anything malformed', () => {
    expect(signedInFromResetLink([{ method: 'password', timestamp: now() }], now())).toBe(false);
    expect(signedInFromResetLink([{ method: 'recovery', timestamp: now() - RESET_WINDOW_SECONDS - 1 }], now())).toBe(false);
    expect(signedInFromResetLink([{ method: 'recovery', timestamp: now() + 3600 }], now())).toBe(false);
    expect(signedInFromResetLink([{ method: 'recovery' }], now())).toBe(false);
    expect(signedInFromResetLink(undefined, now())).toBe(false);
    expect(signedInFromResetLink('recovery', now())).toBe(false);
  });

  it('sends the standard email link back through the callback to the reset page', () => {
    expect(resetRedirectUrl('https://nova.example')).toBe('https://nova.example/auth/callback?next=%2Freset-password');
  });
});

describe('newPasswordErrors', () => {
  it('needs a long enough password, typed the same twice', () => {
    expect(newPasswordErrors('abcdefgh', 'abcdefgh')).toEqual({});
    expect(newPasswordErrors('short', 'short')).toEqual({ newPassword: `Use at least ${PASSWORD_MIN} characters.` });
    expect(newPasswordErrors('x'.repeat(73), 'x'.repeat(73)).newPassword).toMatch(/at most 72/);
    expect(newPasswordErrors('abcdefgh', 'abcdefgX')).toEqual({ confirmPassword: 'The two new passwords are not the same.' });
  });
});

describe('requestPasswordReset', () => {
  it('checks the email before sending anything', async () => {
    const result = await requestPasswordReset(null, form({ email: 'not-an-email' }));
    expect(result?.fieldErrors?.email).toBe('Enter a valid email address.');
    expect(state.calls).toEqual([]);
  });

  it('emails a link that comes back to the reset page, and says the same whether or not the email has a login', async () => {
    const result = await requestPasswordReset(null, form({ email: '  Ana@Example.test ' }));
    expect(state.resetArgs).toEqual(['ana@example.test', { redirectTo: 'https://nova.example/auth/callback?next=%2Freset-password' }]);
    expect(result?.error).toBeUndefined();
    expect(result?.message).toContain('If ana@example.test has a NOVA login, we sent it a link');
  });

  it('asks to wait when Supabase limits how often it sends', async () => {
    state.resetError = { status: 429, message: 'For security purposes, you can only request this after 50 seconds.' };
    const result = await requestPasswordReset(null, form({ email: 'ana@example.test' }));
    expect(result?.error).toMatch(/Wait a few minutes/);
    expect(result?.message).toBeUndefined();
  });

  it('does not pass Supabase’s own error text to the page', async () => {
    state.resetError = { status: 500, message: 'Error sending recovery email' };
    const result = await requestPasswordReset(null, form({ email: 'ana@example.test' }));
    expect(result?.error).toBe('Could not send the email. Try again in a few minutes.');
  });
});

describe('setNewPassword', () => {
  const good = { newPassword: 'new-password-2', confirmPassword: 'new-password-2' };

  it('checks the fields before anything else', async () => {
    const result = await setNewPassword(null, form({ newPassword: 'short', confirmPassword: 'short' }));
    expect(result?.fieldErrors?.newPassword).toBe(`Use at least ${PASSWORD_MIN} characters.`);
    expect(state.calls).toEqual([]);
  });

  it('refuses a session that did not come from a reset link, without changing the password', async () => {
    state.claims = { sub: 'user-1', amr: [{ method: 'password', timestamp: now() }] };
    const result = await setNewPassword(null, form(good));
    expect(result).toEqual({ error: 'This reset link has run out. Ask for a new one.', code: 'expired' });
    expect(state.calls).toEqual([]);
  });

  it('refuses when nobody is signed in', async () => {
    const result = await setNewPassword(null, form(good));
    expect(result?.code).toBe('expired');
    expect(state.calls).toEqual([]);
  });

  it('saves the new password after a reset link, then signs out other devices', async () => {
    state.claims = { sub: 'user-1', amr: [{ method: 'recovery', timestamp: now() - 30 }] };
    const result = await setNewPassword(null, form(good));
    expect(state.calls).toEqual([
      ['updateUser', { password: 'new-password-2' }],
      ['signOut', { scope: 'others' }],
    ]);
    expect(result).toEqual({ message: 'Your password is changed. Use it the next time you sign in.' });
    expect(JSON.stringify(result)).not.toContain('new-password-2');
  });

  it('explains when the new password is the old one or too easy', async () => {
    state.claims = { sub: 'user-1', amr: [{ method: 'otp', timestamp: now() }] };
    state.updateError = { code: 'same_password', message: 'New password should be different from the old password.' };
    expect((await setNewPassword(null, form(good)))?.fieldErrors?.newPassword).toMatch(/already your password/);
    state.updateError = { code: 'weak_password', message: 'Password is known to be weak.' };
    expect((await setNewPassword(null, form(good)))?.fieldErrors?.newPassword).toMatch(/too easy to guess/);
    expect(state.calls.some(([name]) => name === 'signOut')).toBe(false);
  });
});

describe('the reset link', () => {
  it('opens the reset page from the standard email link, and notes a coach sign-in', async () => {
    state.pending = { code: 'ABCD2345', name: 'Ana' };
    expect(await landing(callback, 'https://nova.example/auth/callback?next=%2Freset-password&code=abc')).toBe('/reset-password');
    expect(state.calls).toEqual([['exchangeCodeForSession', 'abc'], ['noteCoachSignIn']]);
  });

  it('asks for a new link when the standard link fails or has no code', async () => {
    state.exchangeError = { message: 'code verifier not found' };
    expect(await landing(callback, 'https://nova.example/auth/callback?next=%2Freset-password&code=abc')).toBe('/forgot-password?error=link');
    expect(await landing(callback, 'https://nova.example/auth/callback?next=%2Freset-password')).toBe('/forgot-password?error=link');
  });

  it('leaves the email confirmation link as it was', async () => {
    expect(await landing(callback, 'https://nova.example/auth/callback')).toBe('/sign-in?error=confirm');
    state.exchangeError = { message: 'code verifier not found' };
    expect(await landing(callback, 'https://nova.example/auth/callback?code=abc')).toBe('/sign-in?error=confirmed');
  });

  it('opens the reset page from the any-browser link', async () => {
    expect(await landing(confirm, 'https://nova.example/auth/confirm?token_hash=hash-1&type=recovery')).toBe('/reset-password');
    expect(state.calls).toEqual([['verifyOtp', { type: 'recovery', token_hash: 'hash-1' }], ['noteCoachSignIn']]);
  });

  it('handles only reset links there, and asks for a new one when the link fails', async () => {
    expect(await landing(confirm, 'https://nova.example/auth/confirm?token_hash=hash-1&type=signup')).toBe('/forgot-password?error=link');
    expect(await landing(confirm, 'https://nova.example/auth/confirm?type=recovery')).toBe('/forgot-password?error=link');
    expect(state.calls).toEqual([]);
    state.verifyError = { message: 'Email link is invalid or has expired' };
    expect(await landing(confirm, 'https://nova.example/auth/confirm?token_hash=hash-1&type=recovery')).toBe('/forgot-password?error=link');
  });
});
