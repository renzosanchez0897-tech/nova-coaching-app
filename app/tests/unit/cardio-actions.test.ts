import { beforeEach, describe, expect, it, vi } from 'vitest';

// The cardio actions: the coach's input is checked before anything is written; the client's toggle goes to the database function.

const state = vi.hoisted(() => ({
  inserts: [] as Record<string, unknown>[],
  deletes: [] as string[],
  rpcs: [] as { fn: string; args: Record<string, unknown> }[],
  writeError: null as { message: string; code?: string } | null,
}));

vi.mock('@/lib/session', () => ({
  requireCoach: async () => ({ role: 'coach', userId: 'user-coach', accountId: 'account-1', isOwner: true }),
  requireClient: async () => ({ role: 'client', userId: 'user-client', clientId: 'client-1', accountId: 'account-1' }),
}));

vi.mock('next/cache', () => ({
  revalidatePath: () => undefined,
}));

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    from: () => ({
      insert: async (row: Record<string, unknown>) => {
        state.inserts.push(row);
        return { error: state.writeError };
      },
      delete: () => ({
        eq: async (_column: string, id: string) => {
          state.deletes.push(id);
          return { error: null };
        },
      }),
    }),
    rpc: async (fn: string, args: Record<string, unknown>) => {
      state.rpcs.push({ fn, args });
      return { error: null };
    },
  }),
}));

import { addCardioSession, removeCardioSession } from '@/app/_actions/cardio';
import { setCardioDone } from '@/app/app/_actions/cardio';

const CLIENT_ID = '3f2a9c1e-7b4d-4e8a-9c2f-1a2b3c4d5e6f';
const SESSION_ID = '9b1d2e3f-4a5b-4c6d-8e7f-0a1b2c3d4e5f';

function form(values: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

const good = {
  clientId: CLIENT_ID,
  name: 'Easy run',
  kind: 'run',
  durationMinutes: '30',
  intensity: 'easy',
  notes: 'Keep it conversational',
  assignedOn: '2026-11-25',
};

beforeEach(() => {
  state.inserts = [];
  state.deletes = [];
  state.rpcs = [];
  state.writeError = null;
});

describe('addCardioSession', () => {
  it('assigns a valid session to the coach’s account, with the coach as the author', async () => {
    const result = await addCardioSession(null, form(good));
    expect(result).toMatchObject({ message: expect.stringContaining('Cardio added') });
    expect(state.inserts[0]).toEqual({
      account_id: 'account-1',
      client_id: CLIENT_ID,
      name: 'Easy run',
      kind: 'run',
      duration_minutes: 30,
      intensity: 'easy',
      notes: 'Keep it conversational',
      assigned_on: '2026-11-25',
      created_by: 'user-coach',
    });
  });

  it('stores an empty intensity and notes as no value', async () => {
    await addCardioSession(null, form({ ...good, intensity: '', notes: '' }));
    expect(state.inserts[0]).toMatchObject({ intensity: null, notes: null });
  });

  it('refuses bad minutes, an unknown kind and a bad date, and writes nothing', async () => {
    const result = await addCardioSession(null, form({ ...good, durationMinutes: '601', kind: 'rowing', assignedOn: 'tomorrow' }));
    expect(result).toMatchObject({
      error: 'Check the highlighted fields.',
      fieldErrors: { durationMinutes: expect.any(String), kind: expect.any(String), assignedOn: expect.any(String) },
    });
    expect(state.inserts).toHaveLength(0);
  });

  it('refuses a missing client id without writing', async () => {
    const result = await addCardioSession(null, form({ ...good, clientId: 'not-an-id' }));
    expect(result).toMatchObject({ error: 'That client could not be found.' });
    expect(state.inserts).toHaveLength(0);
  });
});

describe('removeCardioSession', () => {
  it('removes the session the form names', async () => {
    await removeCardioSession(form({ clientId: CLIENT_ID, id: SESSION_ID }));
    expect(state.deletes).toEqual([SESSION_ID]);
  });

  it('does nothing when an id is not an id', async () => {
    await removeCardioSession(form({ clientId: CLIENT_ID, id: 'x' }));
    expect(state.deletes).toHaveLength(0);
  });
});

describe('setCardioDone', () => {
  it('sends done to the database function', async () => {
    await setCardioDone(form({ id: SESSION_ID, done: 'yes' }));
    expect(state.rpcs[0]).toEqual({ fn: 'complete_cardio_session', args: { p_id: SESSION_ID, p_done: true } });
  });

  it('sends not done when the button sends an empty value', async () => {
    await setCardioDone(form({ id: SESSION_ID, done: '' }));
    expect(state.rpcs[0]).toEqual({ fn: 'complete_cardio_session', args: { p_id: SESSION_ID, p_done: false } });
  });
});
