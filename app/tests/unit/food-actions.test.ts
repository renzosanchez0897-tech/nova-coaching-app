import { beforeEach, describe, expect, it, vi } from 'vitest';

// The food diary actions: the consent check runs first, the input is checked, then the database function is called.

const state = vi.hoisted(() => ({
  consent: true,
  rpcs: [] as { fn: string; args: Record<string, unknown> }[],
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
    from: () => ({
      select: () => ({
        eq: () => ({
          limit: async () => ({ data: state.consent ? [{ id: 'c1' }] : [], error: null }),
        }),
      }),
    }),
    rpc: async (fn: string, args: Record<string, unknown>) => {
      state.rpcs.push({ fn, args });
      return { error: state.rpcError };
    },
  }),
}));

import { addFoodItem, removeFoodItem, setWater } from '@/app/app/_actions/food';

const FOOD_ID = '3f2a9c1e-7b4d-4e8a-9c2f-1a2b3c4d5e6f';
const ITEM_ID = '9b1d2e3f-4a5b-4c6d-8e7f-0a1b2c3d4e5f';

function form(values: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

beforeEach(() => {
  state.consent = true;
  state.rpcs = [];
  state.rpcError = null;
});

describe('addFoodItem', () => {
  it('adds a food to a meal for the day', async () => {
    const result = await addFoodItem(null, form({ date: '2026-11-25', meal: 'lunch', foodId: FOOD_ID, grams: '150.5' }));
    expect(result).toMatchObject({ message: 'Added.' });
    expect(state.rpcs[0]).toEqual({ fn: 'add_meal_item', args: { p_log_date: '2026-11-25', p_meal: 'lunch', p_food_id: FOOD_ID, p_grams: 150.5 } });
  });

  it('refuses without the privacy text accepted, and writes nothing', async () => {
    state.consent = false;
    const result = await addFoodItem(null, form({ date: '2026-11-25', meal: 'lunch', foodId: FOOD_ID, grams: '100' }));
    expect(result).toMatchObject({ error: expect.stringContaining('Accept the privacy text') });
    expect(state.rpcs).toHaveLength(0);
  });

  it('refuses a meal that is not one of the five, a food that is not an id, and bad grams', async () => {
    const result = await addFoodItem(null, form({ date: '2026-11-25', meal: 'brunch', foodId: 'pizza', grams: '0' }));
    expect(result).toMatchObject({
      error: 'Check the highlighted fields.',
      fieldErrors: { meal: expect.any(String), foodId: expect.any(String), grams: expect.any(String) },
    });
    expect(state.rpcs).toHaveLength(0);
  });

  it('shows the database’s window message when the day is outside it', async () => {
    state.rpcError = { message: 'outside_window' };
    const result = await addFoodItem(null, form({ date: '2026-01-01', meal: 'dinner', foodId: FOOD_ID, grams: '100' }));
    expect(result).toMatchObject({ error: 'You can log today, yesterday or tomorrow.' });
  });
});

describe('removeFoodItem', () => {
  it('removes the item the form names', async () => {
    await removeFoodItem(form({ id: ITEM_ID }));
    expect(state.rpcs[0]).toEqual({ fn: 'remove_meal_item', args: { p_item_id: ITEM_ID } });
  });

  it('does nothing for something that is not an id', async () => {
    await removeFoodItem(form({ id: 'x' }));
    expect(state.rpcs).toHaveLength(0);
  });
});

describe('setWater', () => {
  it('sets the cups for the day', async () => {
    await setWater(form({ date: '2026-11-25', cups: '7' }));
    expect(state.rpcs[0]).toEqual({ fn: 'set_water_cups', args: { p_date: '2026-11-25', p_cups: 7 } });
  });

  it('refuses more than 30 cups and writes nothing', async () => {
    await setWater(form({ date: '2026-11-25', cups: '31' }));
    expect(state.rpcs).toHaveLength(0);
  });
});
