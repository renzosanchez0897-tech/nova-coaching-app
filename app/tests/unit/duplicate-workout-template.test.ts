import { beforeEach, describe, expect, it, vi } from 'vitest';
import { newDayDraft, newExerciseDraft, type DayDraft, type LibraryExercise, type TemplateDraft } from '@/lib/workout-templates';

// Duplicate on the program list. A workout day that lost its last exercise (deleted from the library) made the copy
// fail with a thrown error, which replaced the page with an error screen. Now the reason comes back for the card,
// naming the days to fix.

const state = vi.hoisted(() => ({
  draft: null as unknown,
  loadFails: false,
  rpcCalls: [] as { fn: string; args: Record<string, unknown> }[],
  rpcError: null as { message: string; code?: string } | null,
}));

vi.mock('@/lib/session', () => ({
  requireCoach: async () => ({ role: 'coach', userId: 'user-coach', accountId: 'account-1', isOwner: true }),
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));
vi.mock('@/lib/workout-template-data', () => ({
  loadLibraryPage: async () => ({ rows: [], total: 0 }),
  loadTemplateDraft: async () => {
    if (state.loadFails) throw new Error('network');
    return state.draft === null ? null : { draft: state.draft, updatedAt: '2026-12-24T03:24:50Z' };
  },
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      state.rpcCalls.push({ fn, args });
      return { data: state.rpcError ? null : 'new-template-id', error: state.rpcError };
    },
  }),
}));

import { duplicateWorkoutTemplate } from '@/app/_actions/workout-templates';

const TEMPLATE_ID = '9b1d6f3e-2c4a-4e8b-9d7f-1a2b3c4d5e6f';
const abs: LibraryExercise = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Crunch',
  muscle_group: 'Core',
  type: 'strength',
  equipment: null,
  description: null,
  thumbnail_url: null,
  video_url: null,
};

function day(key: string, name: string, patch: Partial<DayDraft> = {}): DayDraft {
  return { ...newDayDraft(key, 0), name, exercises: [{ ...newExerciseDraft(`${key}-a`, abs), reps: '12' }], ...patch };
}

function program(days: DayDraft[]): TemplateDraft {
  return { name: 'Sam', notes: '', days };
}

beforeEach(() => {
  state.draft = null;
  state.loadFails = false;
  state.rpcCalls = [];
  state.rpcError = null;
});

describe('duplicateWorkoutTemplate', () => {
  it('copies a program as "(copy)" and returns the new id for the card to open', async () => {
    state.draft = program([day('1', 'Push'), day('2', 'Rest', { kind: 'rest', exercises: [] })]);
    const result = await duplicateWorkoutTemplate(TEMPLATE_ID);
    expect(result).toEqual({ ok: true, id: 'new-template-id' });
    expect(state.rpcCalls).toHaveLength(1);
    expect(state.rpcCalls[0].fn).toBe('save_workout_template');
    expect(state.rpcCalls[0].args).toMatchObject({ p_account_id: 'account-1', p_template_id: null, p_name: 'Sam (copy)' });
  });

  it('names the workout days with no exercises instead of throwing, and copies nothing', async () => {
    state.draft = program([
      day('1', 'Push'),
      day('2', 'Rest + abs', { exercises: [] }),
      day('3', 'Legs'),
      day('4', 'Rest + abs', { exercises: [] }),
    ]);
    const result = await duplicateWorkoutTemplate(TEMPLATE_ID);
    expect(result).toEqual({
      ok: false,
      error:
        'This program cannot be copied yet. “Rest + abs” (day 2) and “Rest + abs” (day 4) have no exercises. Press Edit, then add an exercise to each or make them rest days. Save it, then press Duplicate again.',
    });
    expect(state.rpcCalls).toHaveLength(0);
  });

  it('says it for one empty day too', async () => {
    state.draft = program([day('1', 'Pull', { exercises: [] }), day('2', 'Legs')]);
    const result = await duplicateWorkoutTemplate(TEMPLATE_ID);
    expect(result).toMatchObject({
      ok: false,
      error: expect.stringContaining('“Pull” (day 1) has no exercises. Press Edit, then add an exercise to it or make it a rest day.'),
    });
  });

  it('names a day with another problem, such as an exercise with no reps', async () => {
    const noReps = day('2', 'Arms');
    noReps.exercises[0].reps = '';
    state.draft = program([day('1', 'Push'), noReps]);
    const result = await duplicateWorkoutTemplate(TEMPLATE_ID);
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining('Press Edit and fix what it shows on “Arms” (day 2).') });
    expect(state.rpcCalls).toHaveLength(0);
  });

  it('returns words, not a thrown error, when the program is missing, cannot load or cannot be saved', async () => {
    await expect(duplicateWorkoutTemplate('not-an-id')).resolves.toMatchObject({ ok: false, error: expect.stringContaining('could not be found') });
    state.draft = null;
    await expect(duplicateWorkoutTemplate(TEMPLATE_ID)).resolves.toMatchObject({ ok: false, error: expect.stringContaining('could not be found') });
    state.loadFails = true;
    await expect(duplicateWorkoutTemplate(TEMPLATE_ID)).resolves.toMatchObject({ ok: false, error: expect.stringContaining('Try again') });
    state.loadFails = false;
    state.draft = program([day('1', 'Push')]);
    state.rpcError = { message: 'boom' };
    await expect(duplicateWorkoutTemplate(TEMPLATE_ID)).resolves.toMatchObject({ ok: false });
  });
});
