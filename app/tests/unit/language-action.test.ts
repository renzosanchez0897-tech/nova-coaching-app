import { beforeEach, describe, expect, it, vi } from 'vitest';

// The Language row in Settings: the choice goes into the person's sign-in data, a new token is asked for, and the device
// remembers it for the pages before sign-in.

const state = vi.hoisted(() => ({
  signedIn: true,
  updates: [] as unknown[],
  refreshed: 0,
  updateError: null as { message: string } | null,
  cookies: [] as unknown[][],
  revalidated: [] as unknown[][],
}));

vi.mock('@/lib/session', () => ({ getSignedInClaims: async () => (state.signedIn ? { userId: 'user-1', metadata: {} } : null) }));
vi.mock('next/cache', () => ({ revalidatePath: (...args: unknown[]) => void state.revalidated.push(args) }));
vi.mock('next/headers', () => ({ cookies: async () => ({ set: (...args: unknown[]) => void state.cookies.push(args) }) }));
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      updateUser: async (values: unknown) => {
        state.updates.push(values);
        return { error: state.updateError };
      },
      refreshSession: async () => {
        state.refreshed += 1;
        return { error: null };
      },
    },
  }),
}));

import { saveLanguage } from '@/app/_actions/language';

function choice(language: string): FormData {
  const data = new FormData();
  data.set('language', language);
  return data;
}

beforeEach(() => {
  Object.assign(state, { signedIn: true, updates: [], refreshed: 0, updateError: null, cookies: [], revalidated: [] });
});

describe('saveLanguage', () => {
  it('saves Portuguese for the person and on the device, and shows every page again', async () => {
    expect(await saveLanguage(null, choice('pt'))).toEqual({ message: 'Saved.' });
    expect(state.updates).toEqual([{ data: { language: 'pt' } }]);
    expect(state.refreshed).toBe(1);
    expect(state.cookies[0].slice(0, 2)).toEqual(['nova_language', 'pt']);
    expect(state.revalidated).toEqual([['/', 'layout']]);
  });

  it('refuses a language that is not on the list, before anything is sent', async () => {
    expect(await saveLanguage(null, choice('fr'))).toEqual({ error: 'Choose a language from the list.' });
    expect(state.updates).toEqual([]);
  });

  it('says so when it could not be saved, and leaves the device as it was', async () => {
    state.updateError = { message: 'down' };
    expect(await saveLanguage(null, choice('pt'))).toEqual({ error: 'Could not save your language. Try again.' });
    expect(state.cookies).toEqual([]);
  });

  it('sends a signed-out visitor to sign in', async () => {
    state.signedIn = false;
    await expect(saveLanguage(null, choice('pt'))).rejects.toThrow('redirect /sign-in');
  });
});
