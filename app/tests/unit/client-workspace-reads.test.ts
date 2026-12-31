import { describe, expect, it, vi } from 'vitest';
import { loadGoals, loadInstructions, loadNotes, loadRoster, clientSummary } from '@/lib/clients/workspace';
import { registry } from '@/lib/tools';
import type { ToolContext } from '@/lib/tools/types';
import { fakeClient } from '../mcp/fake-supabase';

// The client reads behind the list, the profile tabs and the tools, on a fixed day so the answers never depend on the clock.

const ALPHA = 'c0000000-0000-4000-8000-0000000000a1';
const BETA = 'c0000000-0000-4000-8000-0000000000b2';
const BUILD = 'b0000000-0000-4000-8000-000000000001';
const TODAY = '2026-11-20';

const TABLES = {
  clients: [
    {
      id: ALPHA,
      name: 'Alpha Client',
      status: 'active',
      phase: 'paused',
      program_phase_id: BUILD,
      checkin_day: 'fri',
      checkin_every_weeks: 1,
      joined_at: null,
      contact_email: 'private@example.test',
    },
    {
      id: BETA,
      name: 'Beta Client',
      status: 'invited',
      phase: null,
      program_phase_id: null,
      checkin_day: null,
      checkin_every_weeks: null,
      joined_at: null,
    },
  ],
  phases: [{ id: BUILD, name: 'Build' }],
  client_tags: [{ client_id: ALPHA, tag: 'new' }],
  check_ins: [{ client_id: ALPHA, week_start: '2026-11-16' }],
  imported_submissions: [
    { client_id: ALPHA, kind: 'check_in', submitted_on: '2026-11-09' },
    { client_id: ALPHA, kind: 'intake', submitted_on: '2026-01-01' },
  ],
  goals: [
    { id: 'g1', client_id: ALPHA, title: 'Sleep', target: null, due_on: null, status: 'open', completed_at: null, created_at: '2026-11-01T00:00:00Z' },
    { id: 'g2', client_id: ALPHA, title: 'Walk', target: '10k', due_on: null, status: 'done', completed_at: '2026-11-10T00:00:00Z', created_at: '2026-11-02T00:00:00Z' },
  ],
  client_coach_notes: [
    { id: 'n1', client_id: ALPHA, body: 'Pinned note', log_date: '2026-11-01', pinned: true, tags: ['plan'], created_at: '2026-11-01T09:00:00Z' },
    { id: 'n2', client_id: ALPHA, body: 'Plain note', log_date: '2026-11-15', pinned: false, tags: [], created_at: '2026-11-15T09:00:00Z' },
  ],
  client_instructions: [{ client_id: ALPHA, body: 'Drink water with breakfast.', updated_at: '2026-11-12T10:00:00Z' }],
};

function context(): ToolContext {
  return {
    supabase: fakeClient({ tables: TABLES }),
    accountId: 'account-1',
    userId: 'user-1',
    role: 'owner',
    actor: 'user',
    features: [],
    audit: vi.fn(async () => undefined),
  };
}

describe('clientSummary: the state and the numbers on the overview', () => {
  it('gives the check-in state from the latest check-in of either kind, and the next date', async () => {
    const summary = await clientSummary(fakeClient({ tables: TABLES }), ALPHA, TODAY);
    expect(summary?.lastCheckIn).toBe('2026-11-16');
    expect(summary?.checkIn).toEqual({ state: 'on_time', dueOn: '2026-11-27', lastCheckIn: '2026-11-16' });
    expect(summary?.nextCheckInOn).toBe('2026-11-27');
  });

  it('counts the check-in weeks over the last twelve weeks, and the goals by status', async () => {
    const summary = await clientSummary(fakeClient({ tables: TABLES }), ALPHA, TODAY);
    expect(summary?.checkInRate).toEqual({ submitted: 2, expected: 12 });
    expect(summary?.goals).toEqual({ open: 1, done: 1, dropped: 0 });
  });

  it('shows no schedule and no rate for a client without check-in settings', async () => {
    const summary = await clientSummary(fakeClient({ tables: TABLES }), BETA, TODAY);
    expect(summary?.checkIn.state).toBe('not_scheduled');
    expect(summary?.nextCheckInOn).toBeNull();
    expect(summary?.checkInRate).toBeNull();
    expect(summary?.goals).toEqual({ open: 0, done: 0, dropped: 0 });
  });

  it('returns null for a client the coach cannot see', async () => {
    expect(await clientSummary(fakeClient({ tables: TABLES }), '00000000-0000-4000-8000-0000000000ff', TODAY)).toBeNull();
  });
});

describe('loadRoster: every client, with the same states', () => {
  it('lists the clients by name, with the state of each', async () => {
    const roster = await loadRoster(fakeClient({ tables: TABLES }), TODAY);
    expect(roster.map((row) => row.name)).toEqual(['Alpha Client', 'Beta Client']);
    expect(roster[0]).toMatchObject({
      tags: ['new'],
      program_phase_name: 'Build',
      checkIn: { state: 'on_time' },
      goals: { open: 1, done: 1, dropped: 0 },
    });
    expect(roster[1]).toMatchObject({ tags: [], program_phase_name: null });
    expect(roster[1]).toMatchObject({ checkIn: { state: 'not_scheduled' } });
  });
});

describe('the profile reads', () => {
  it('reads the goals of one client', async () => {
    const goals = await loadGoals(fakeClient({ tables: TABLES }), ALPHA);
    expect(goals.map((goal) => goal.title).sort()).toEqual(['Sleep', 'Walk']);
  });

  it('reads the notes of one client, with their pin and tags', async () => {
    const notes = await loadNotes(fakeClient({ tables: TABLES }), ALPHA);
    expect(notes.map((note) => [note.body, note.pinned, note.tags]).sort()).toEqual([
      ['Pinned note', true, ['plan']],
      ['Plain note', false, []],
    ]);
  });

  it('reads the instructions of one client, and none when there are none', async () => {
    expect(await loadInstructions(fakeClient({ tables: TABLES }), ALPHA)).toEqual({
      body: 'Drink water with breakfast.',
      updated_at: '2026-11-12T10:00:00Z',
    });
    expect(await loadInstructions(fakeClient({ tables: TABLES }), BETA)).toBeNull();
  });
});

describe('the read tools', () => {
  it('are all registered and read only: none of them writes an audit row', async () => {
    const ctx = context();
    for (const name of ['get_client_summary', 'list_goals', 'get_client_notes', 'get_instructions']) {
      const result = await registry.run(name, ctx, { client_id: ALPHA });
      expect(result.ok).toBe(true);
    }
    expect(ctx.audit).not.toHaveBeenCalled();
  });

  it('return the client’s goals, notes and instructions', async () => {
    const goals = await registry.run('list_goals', context(), { client_id: ALPHA });
    expect((goals as { value: { goals: unknown[] } }).value.goals).toHaveLength(2);
    const notes = await registry.run('get_client_notes', context(), { client_id: ALPHA });
    expect((notes as { value: { notes: unknown[] } }).value.notes).toHaveLength(2);
    const instructions = await registry.run('get_instructions', context(), { client_id: ALPHA });
    expect((instructions as { value: { instructions: { body: string } } }).value.instructions.body).toContain('water');
  });

  it('give a null summary for an id that is not a client', async () => {
    const result = await registry.run('get_client_summary', context(), { client_id: '00000000-0000-4000-8000-0000000000ff' });
    expect(result).toEqual({ ok: true, value: { summary: null } });
  });

  it('do not return the contact email in the summary', async () => {
    const result = await registry.run('get_client_summary', context(), { client_id: ALPHA });
    expect(JSON.stringify(result)).not.toContain('private@example.test');
  });
});
