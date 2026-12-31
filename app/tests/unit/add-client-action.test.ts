import { beforeEach, describe, expect, it, vi } from 'vitest';

// The add client action: the starting phase is checked before anything is written, and a blank phase means none.

const state = vi.hoisted(() => ({
  calls: [] as { fn: string; args: Record<string, unknown> }[],
  rpcError: null as { message: string; code?: string } | null,
}));

vi.mock('@/lib/session', () => ({
  requireCoach: async () => ({ role: 'coach', userId: 'user-coach', accountId: 'account-1', isOwner: true }),
}));

vi.mock('next/cache', () => ({
  revalidatePath: () => undefined,
}));

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      state.calls.push({ fn, args });
      return { error: state.rpcError };
    },
  }),
}));

import { addClient } from '@/app/_actions/clients';

const PHASE_ID = '3f2a9c1e-7b4d-4e8a-9c2f-1a2b3c4d5e6f';

function form(values: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

const base = { name: 'Ana Lopez', contactEmail: '', birthDate: '1990-05-01' };

beforeEach(() => {
  state.calls = [];
  state.rpcError = null;
});

describe('addClient starting phase', () => {
  it('passes no phase to the database when the phase is left blank', async () => {
    const result = await addClient(null, form({ ...base, programPhaseId: '' }));
    expect(result).toMatchObject({ code: expect.any(String) });
    expect(state.calls).toHaveLength(1);
    expect(state.calls[0].fn).toBe('add_client');
    expect(state.calls[0].args).toMatchObject({ p_account_id: 'account-1', p_name: 'Ana Lopez', p_program_phase_id: null });
  });

  it('passes the chosen phase to the database', async () => {
    const result = await addClient(null, form({ ...base, programPhaseId: PHASE_ID }));
    expect(result).toMatchObject({ code: expect.any(String) });
    expect(state.calls[0].args).toMatchObject({ p_program_phase_id: PHASE_ID });
  });

  it('refuses a phase that is not an id, names the field, and writes nothing', async () => {
    const result = await addClient(null, form({ ...base, programPhaseId: 'Build' }));
    expect(result).toMatchObject({ fieldErrors: { programPhaseId: 'Choose a phase from the list.' }, values: { programPhaseId: 'Build' } });
    expect(state.calls).toHaveLength(0);
  });

  it('keeps the chosen phase in the form when the database refuses the client', async () => {
    state.rpcError = { message: 'invalid_input' };
    const result = await addClient(null, form({ ...base, programPhaseId: PHASE_ID }));
    expect(result).toMatchObject({ error: 'Check the details and try again.', values: { programPhaseId: PHASE_ID } });
  });
});
