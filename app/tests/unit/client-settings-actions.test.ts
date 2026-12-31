import { beforeEach, describe, expect, it, vi } from 'vitest';

// The client's save actions: the input is checked before anything is sent, and the database refusal reaches the form.

const state = vi.hoisted(() => ({
  calls: [] as { fn: string; args: Record<string, unknown> }[],
  rpcError: null as { message: string; code?: string } | null,
}));

vi.mock('@/lib/session', () => ({
  requireClient: async () => ({ role: 'client', userId: 'user-client', clientId: 'client-1', accountId: 'account-1' }),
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
    auth: {
      updateUser: async () => ({ data: {}, error: null }),
    },
  }),
}));

import { savePreferences, saveProfile } from '@/app/app/_actions/settings';
import { setPurposeConsent, submitPrivacyRequest } from '@/app/app/_actions/privacy-center';

function form(values: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

const goodPreferences = {
  weightUnit: 'lb',
  bodyUnit: 'in',
  temperatureUnit: 'f',
  distanceUnit: 'mi',
  workoutWeightUnit: 'lb',
  dailyLogReminder: '07:15',
};

beforeEach(() => {
  state.calls = [];
  state.rpcError = null;
});

describe('savePreferences', () => {
  it('saves valid choices, and the league checkbox as true or false', async () => {
    const result = await savePreferences(null, form({ ...goodPreferences }));
    expect(result).toMatchObject({ message: 'Saved.' });
    expect(state.calls[0]).toEqual({
      fn: 'save_client_preferences',
      args: {
        p_weight_unit: 'lb',
        p_body_unit: 'in',
        p_temperature_unit: 'f',
        p_distance_unit: 'mi',
        p_workout_weight_unit: 'lb',
        p_show_todo_count: true,
        p_league_opt_out: false,
        p_daily_log_reminder: '07:15',
      },
    });
  });

  it('refuses a reminder time that is not on a slot, and sends nothing', async () => {
    const result = await savePreferences(null, form({ ...goodPreferences, dailyLogReminder: '07:10' }));
    expect(result).toMatchObject({ error: 'Check the highlighted fields.', fieldErrors: { dailyLogReminder: expect.any(String) } });
    expect(state.calls).toHaveLength(0);
  });

  it('refuses a unit that is not offered, and sends nothing', async () => {
    const result = await savePreferences(null, form({ ...goodPreferences, weightUnit: 'stone' }));
    expect(result).toMatchObject({ fieldErrors: { weightUnit: 'Choose kg or lb.' } });
    expect(state.calls).toHaveLength(0);
  });
});

describe('saveProfile', () => {
  const good = { name: 'Client One', phone: '+1 555 0100', gender: '', birthDate: '1990-05-01' };

  it('saves an adult profile and sends an empty birth date as null', async () => {
    expect(await saveProfile(null, form(good))).toMatchObject({ message: 'Saved.' });
    expect(state.calls[0].args).toMatchObject({ p_name: 'Client One', p_birth_date: '1990-05-01' });
    await saveProfile(null, form({ ...good, birthDate: '' }));
    expect(state.calls[1].args).toMatchObject({ p_birth_date: null });
  });

  it('refuses a birth date that makes the client under 18, with a clear message', async () => {
    const result = await saveProfile(null, form({ ...good, birthDate: '2015-01-01' }));
    expect(result).toMatchObject({ fieldErrors: { birthDate: expect.stringContaining('guardian consent') } });
    expect(state.calls).toHaveLength(0);
  });

  it('refuses an empty name', async () => {
    const result = await saveProfile(null, form({ ...good, name: '   ' }));
    expect(result).toMatchObject({ fieldErrors: { name: expect.any(String) } });
    expect(state.calls).toHaveLength(0);
  });
});

describe('setPurposeConsent', () => {
  it('records a grant with the current privacy text version', async () => {
    const result = await setPurposeConsent(null, form({ purpose: 'ai', action: 'granted' }));
    expect(result).toMatchObject({ message: expect.stringContaining('Permission recorded') });
    expect(state.calls[0]).toEqual({
      fn: 'record_purpose_consent',
      args: { p_purpose: 'ai', p_action: 'granted', p_version: 'draft-unapproved-1', p_detail: null },
    });
  });

  it('shows the database refusal for a minor, and keeps the form honest', async () => {
    state.rpcError = { message: 'guardian_consent_required' };
    const result = await setPurposeConsent(null, form({ purpose: 'marketing', action: 'granted' }));
    expect(result).toMatchObject({ error: 'Clients under 18 need guardian consent first. Ask your coach.' });
  });

  it('refuses an unknown purpose or action, and sends nothing', async () => {
    expect(await setPurposeConsent(null, form({ purpose: 'ads', action: 'granted' }))).toMatchObject({ error: expect.any(String) });
    expect(await setPurposeConsent(null, form({ purpose: 'ai', action: 'deleted' }))).toMatchObject({ error: expect.any(String) });
    expect(state.calls).toHaveLength(0);
  });
});

describe('submitPrivacyRequest', () => {
  it('sends a valid request', async () => {
    const result = await submitPrivacyRequest(null, form({ kind: 'export', details: 'Monthly copy please' }));
    expect(result).toMatchObject({ message: 'Request sent. Your coach will see it.' });
    expect(state.calls[0]).toEqual({ fn: 'create_privacy_request', args: { p_kind: 'export', p_details: 'Monthly copy please' } });
  });

  it('refuses an unknown kind and an over-long note', async () => {
    expect(await submitPrivacyRequest(null, form({ kind: 'sell', details: '' }))).toMatchObject({ fieldErrors: { kind: expect.any(String) } });
    expect(await submitPrivacyRequest(null, form({ kind: 'access', details: 'x'.repeat(1001) }))).toMatchObject({
      fieldErrors: { details: expect.any(String) },
    });
    expect(state.calls).toHaveLength(0);
  });
});
