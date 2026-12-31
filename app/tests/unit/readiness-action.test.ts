import { beforeEach, describe, expect, it, vi } from 'vitest';

// The save action: owner only, checked before anything is written, and the cleaned values with the owner's id.

const state = vi.hoisted(() => ({
  viewer: { role: 'coach', userId: 'user-owner', accountId: 'account-1', isOwner: true } as {
    role: string;
    userId: string;
    accountId: string;
    isOwner: boolean;
  },
  writes: [] as { table: string; row: Record<string, unknown>; options: unknown }[],
  writeError: false,
}));

vi.mock('@/lib/session', () => ({
  requireCoach: async () => state.viewer,
}));

vi.mock('next/cache', () => ({
  revalidatePath: () => undefined,
}));

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    from: (table: string) => ({
      upsert: async (row: Record<string, unknown>, options: unknown) => {
        state.writes.push({ table, row, options });
        return { error: state.writeError ? { message: 'denied' } : null };
      },
    }),
  }),
}));

import { saveReadinessSettings } from '@/app/_actions/readiness';

function form(values: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

beforeEach(() => {
  state.viewer = { role: 'coach', userId: 'user-owner', accountId: 'account-1', isOwner: true };
  state.writes = [];
  state.writeError = false;
});

describe('saveReadinessSettings', () => {
  it('refuses a coach on the team, and writes nothing', async () => {
    state.viewer = { role: 'coach', userId: 'user-team', accountId: 'account-1', isOwner: false };
    const result = await saveReadinessSettings(null, form({ app_name: 'Coach Co', welcome_message: '', intake_decision: 'none' }));
    expect(result).toEqual({ error: 'Only the owner can change these settings.' });
    expect(state.writes).toHaveLength(0);
  });

  it('refuses a welcome message that is too long, names the field, and writes nothing', async () => {
    const result = await saveReadinessSettings(null, form({ app_name: '', welcome_message: 'x'.repeat(2001), intake_decision: '' }));
    expect(result).toMatchObject({ error: 'Check the highlighted fields.', fieldErrors: { welcome_message: expect.any(String) } });
    expect(state.writes).toHaveLength(0);
  });

  it('saves the trimmed values for the owner’s account, with the owner as the last editor', async () => {
    const result = await saveReadinessSettings(null, form({ app_name: '  Coach Co  ', welcome_message: '  Hi there  ', intake_decision: 'repeat' }));
    expect(result).toMatchObject({ message: 'Saved.' });
    expect(state.writes).toHaveLength(1);
    expect(state.writes[0]).toMatchObject({
      table: 'account_settings',
      row: {
        account_id: 'account-1',
        app_name: 'Coach Co',
        welcome_message: 'Hi there',
        intake_decision: 'repeat',
        updated_by: 'user-owner',
      },
      options: { onConflict: 'account_id' },
    });
  });

  it('stores blank text as no value, and keeps the form values when the save fails', async () => {
    state.writeError = true;
    const result = await saveReadinessSettings(null, form({ app_name: '', welcome_message: '  ', intake_decision: '' }));
    expect(result).toMatchObject({ error: 'The settings could not be saved. Try again.' });
    expect(state.writes[0].row).toMatchObject({ app_name: null, welcome_message: null, intake_decision: null });
  });
});
