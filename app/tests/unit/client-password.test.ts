import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PASSWORD_MIN, passwordChangeErrors } from '@/lib/password';

// A client changes their own password from Settings: the current password is checked first, the new one is saved, and
// the other signed-in devices are signed out. Passwords never come back in the form's state.

const state = vi.hoisted(() => ({
  email: 'ana@example.com' as string | null,
  signInError: null as { status?: number; message: string } | null,
  updateError: null as { code?: string; message: string } | null,
  calls: [] as string[],
  signInArgs: null as { email: string; password: string } | null,
  updateArgs: null as Record<string, unknown> | null,
  signOutArgs: null as Record<string, unknown> | null,
}));

vi.mock('@/lib/session', () => ({
  requireClient: async () => ({ role: 'client', userId: 'user-client', clientId: 'client-1', accountId: 'account-1' }),
  getSignedInClaims: async () => ({ userId: 'user-client', email: state.email, metadata: {} }),
}));

vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      signInWithPassword: async (args: { email: string; password: string }) => {
        state.calls.push('signIn');
        state.signInArgs = args;
        return { data: {}, error: state.signInError };
      },
      updateUser: async (args: Record<string, unknown>) => {
        state.calls.push('update');
        state.updateArgs = args;
        return { data: {}, error: state.updateError };
      },
      signOut: async (args: Record<string, unknown>) => {
        state.calls.push('signOut');
        state.signOutArgs = args;
        return { error: null };
      },
    },
  }),
}));

import { changePassword } from '@/app/app/_actions/settings';

function form(values: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

const good = { currentPassword: 'old-password-1', newPassword: 'new-password-2', confirmPassword: 'new-password-2' };

beforeEach(() => {
  state.email = 'ana@example.com';
  state.signInError = null;
  state.updateError = null;
  state.calls = [];
  state.signInArgs = null;
  state.updateArgs = null;
  state.signOutArgs = null;
});

describe('passwordChangeErrors', () => {
  it('accepts a valid change', () => {
    expect(passwordChangeErrors({ current: 'a', next: 'abcdefgh', confirm: 'abcdefgh' })).toEqual({});
  });

  it('needs the current password, a long enough new one, and the same new one twice', () => {
    expect(passwordChangeErrors({ current: '', next: 'short', confirm: 'x' })).toEqual({
      currentPassword: 'Enter your current password.',
      newPassword: `Use at least ${PASSWORD_MIN} characters.`,
    });
    expect(passwordChangeErrors({ current: 'a', next: 'abcdefgh', confirm: 'abcdefgX' })).toEqual({
      confirmPassword: 'The two new passwords are not the same.',
    });
    expect(passwordChangeErrors({ current: 'abcdefgh', next: 'abcdefgh', confirm: 'abcdefgh' }).newPassword).toMatch(/different/);
    expect(passwordChangeErrors({ current: 'a', next: 'x'.repeat(73), confirm: 'x'.repeat(73) }).newPassword).toMatch(/at most 72/);
  });
});

describe('changePassword', () => {
  it('checks the current password, saves the new one and signs out the other devices', async () => {
    const result = await changePassword(null, form(good));
    expect(result).toEqual({ message: expect.stringMatching(/password is changed/) });
    expect(state.calls).toEqual(['signIn', 'update', 'signOut']);
    expect(state.signInArgs).toEqual({ email: 'ana@example.com', password: 'old-password-1' });
    expect(state.updateArgs).toEqual({ password: 'new-password-2' });
    expect(state.signOutArgs).toEqual({ scope: 'others' });
  });

  it('refuses a wrong current password without changing anything', async () => {
    state.signInError = { status: 400, message: 'Invalid login credentials' };
    const result = await changePassword(null, form(good));
    expect(result?.fieldErrors).toEqual({ currentPassword: 'Your current password is not right.' });
    expect(state.calls).toEqual(['signIn']);
  });

  it('says to wait when there were too many tries', async () => {
    state.signInError = { status: 429, message: 'rate limited' };
    const result = await changePassword(null, form(good));
    expect(result?.error).toMatch(/Too many tries/);
    expect(state.calls).toEqual(['signIn']);
  });

  it('checks the fields before anything is sent, and never sends passwords back', async () => {
    const result = await changePassword(null, form({ currentPassword: 'old', newPassword: 'short', confirmPassword: 'short' }));
    expect(result?.fieldErrors?.newPassword).toMatch(/at least/);
    expect(result?.values).toBeUndefined();
    expect(state.calls).toEqual([]);
  });

  it('explains a password the auth server refuses', async () => {
    state.updateError = { code: 'weak_password', message: 'weak' };
    expect((await changePassword(null, form(good)))?.fieldErrors?.newPassword).toMatch(/too easy to guess/);
    state.updateError = { code: 'same_password', message: 'same' };
    expect((await changePassword(null, form(good)))?.fieldErrors?.newPassword).toMatch(/different/);
  });

  it('cannot check a password without an email on the account', async () => {
    state.email = null;
    expect((await changePassword(null, form(good)))?.error).toMatch(/no email/);
    expect(state.calls).toEqual([]);
  });
});
