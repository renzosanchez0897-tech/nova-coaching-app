import { describe, expect, it, vi } from 'vitest';
import { registry } from '@/lib/tools';
import { schema } from '@/lib/tools/schema';
import type { ToolContext } from '@/lib/tools/types';

const CLIENT = 'c0000000-0000-4000-8000-0000000000a1';
const GOAL = 'd0000000-0000-4000-8000-000000000001';
const NOTE = 'e0000000-0000-4000-8000-000000000001';
const PHASE = 'f0000000-0000-4000-8000-000000000001';
const QUESTION = 'a1000000-0000-4000-8000-000000000001';
const FAILURE = 'The tool stopped unexpectedly. Nothing else was done.';

type Result = { data: unknown; error: { message: string; code?: string } | null };

// A stand-in for the signed-in Supabase client. Each table answers with the result given for it; each function answers
// with the result given for its name. Every call is recorded.
function stubSupabase(options: { tables?: Record<string, Result>; rpc?: Record<string, Result> } = {}) {
  const rpcCalls: { name: string; args: unknown }[] = [];
  const supabase = {
    from(table: string) {
      const result = options.tables?.[table] ?? { data: null, error: null };
      const chain: Record<string, unknown> = {};
      for (const method of ['select', 'insert', 'update', 'upsert', 'eq', 'order']) chain[method] = () => chain;
      chain.maybeSingle = async () => result;
      chain.single = async () => result;
      chain.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) => Promise.resolve(result).then(resolve, reject);
      return chain;
    },
    async rpc(name: string, args: unknown) {
      rpcCalls.push({ name, args });
      return options.rpc?.[name] ?? { data: null, error: null };
    },
  };
  return { supabase, rpcCalls };
}

function context(supabase: unknown, overrides: Partial<ToolContext> = {}): ToolContext {
  return {
    supabase,
    accountId: 'account-1',
    userId: 'user-1',
    role: 'owner',
    actor: 'user',
    features: [],
    audit: vi.fn(async () => undefined),
    ...overrides,
  } as unknown as ToolContext;
}

describe('the write tools are on the registry, for the coaches, and each one writes', () => {
  it('lists the writes and the one read of phases', () => {
    const writes = registry.tools.filter((tool) => tool.effect === 'write').map((tool) => tool.name).sort();
    expect(writes).toEqual([
      'add_client_note',
      'set_client_check_ins',
      'set_client_daily_log_trackers',
      'set_client_phase',
      'set_client_step_goal',
      'set_client_tags',
      'set_intake_profile_field',
      'update_client_note',
      'update_client_profile',
      'update_instructions',
      'update_phase',
      'upsert_goal',
    ]);
    for (const tool of registry.tools.filter((item) => item.effect === 'write')) {
      expect(tool.roles).toEqual(['owner', 'coach']);
    }
  });
});

describe('upsert_goal', () => {
  it('refuses bad input before any query runs', async () => {
    const { supabase } = stubSupabase();
    const ctx = context(supabase);
    const bad = [
      { client_id: 'nope', title: 'Sleep', status: 'open' },
      { client_id: CLIENT, title: '', status: 'open' },
      { client_id: CLIENT, title: 'Sleep', status: 'maybe' },
      { client_id: CLIENT, title: 'Sleep', status: 'open', due_on: '2026-13-40' },
      { client_id: CLIENT, title: 'Sleep', status: 'open', owner: 'me' },
    ];
    for (const args of bad) {
      expect(await registry.run('upsert_goal', ctx, args)).toMatchObject({ ok: false, code: 'invalid_input' });
    }
    expect(ctx.audit).not.toHaveBeenCalled();
  });

  it('adds a goal, and audits the add against the client', async () => {
    const { supabase } = stubSupabase({ tables: { goals: { data: { id: GOAL, status: 'open' }, error: null } } });
    const ctx = context(supabase);
    const result = await registry.run('upsert_goal', ctx, { client_id: CLIENT, title: 'Sleep seven hours', status: 'open', target: '', due_on: null });
    expect(result).toEqual({ ok: true, value: { goal: { id: GOAL, status: 'open' } } });
    expect(ctx.audit).toHaveBeenCalledWith('upsert_goal', CLIENT);
  });

  it('refuses to change a goal that is not this client’s, with a message the coach can read', async () => {
    const { supabase } = stubSupabase({ tables: { goals: { data: null, error: null } } });
    const ctx = context(supabase);
    const result = await registry.run('upsert_goal', ctx, { client_id: CLIENT, goal_id: GOAL, title: 'Sleep', status: 'done' });
    expect(result).toEqual({ ok: false, code: 'not_found', message: 'That goal could not be found.' });
    expect(ctx.audit).not.toHaveBeenCalled();
  });

  it('gives the fixed failure message for a database error, never the error text', async () => {
    const { supabase } = stubSupabase({ tables: { goals: { data: null, error: { message: 'duplicate key value on goals_pkey' } } } });
    const result = await registry.run('upsert_goal', context(supabase), { client_id: CLIENT, title: 'Sleep', status: 'open' });
    expect(result).toEqual({ ok: false, code: 'failed', message: FAILURE });
  });
});

describe('add_client_note and update_client_note', () => {
  it('adds a note with tags, and refuses more than ten tags or a tag that is too long', async () => {
    const { supabase } = stubSupabase({ tables: { client_coach_notes: { data: { id: NOTE }, error: null } } });
    const ctx = context(supabase);
    expect(await registry.run('add_client_note', ctx, { client_id: CLIENT, body: 'Plan review', tags: ['plan'], pinned: true })).toEqual({
      ok: true,
      value: { note: { id: NOTE } },
    });
    expect(ctx.audit).toHaveBeenCalledWith('add_client_note', CLIENT);
    const tooMany = await registry.run('add_client_note', context(supabase), { client_id: CLIENT, body: 'x', tags: Array(11).fill('t') });
    expect(tooMany).toMatchObject({ ok: false, code: 'invalid_input' });
    const longTag = await registry.run('add_client_note', context(supabase), { client_id: CLIENT, body: 'x', tags: ['x'.repeat(31)] });
    expect(longTag).toMatchObject({ ok: false, code: 'invalid_input' });
  });

  it('refuses an update that changes nothing, and a note that is not this client’s', async () => {
    const { supabase } = stubSupabase({ tables: { client_coach_notes: { data: null, error: null } } });
    const nothing = await registry.run('update_client_note', context(supabase), { client_id: CLIENT, note_id: NOTE });
    expect(nothing).toEqual({ ok: false, code: 'invalid_input', message: 'Give pinned, tags, or both.' });
    const missing = await registry.run('update_client_note', context(supabase), { client_id: CLIENT, note_id: NOTE, pinned: true });
    expect(missing).toEqual({ ok: false, code: 'not_found', message: 'That note could not be found.' });
  });
});

describe('update_instructions', () => {
  it('saves the instructions, and an empty body is allowed to clear them', async () => {
    const { supabase } = stubSupabase({ tables: { client_instructions: { data: { updated_at: '2026-11-20T10:00:00Z' }, error: null } } });
    const ctx = context(supabase);
    expect(await registry.run('update_instructions', ctx, { client_id: CLIENT, body: 'Walk daily.' })).toEqual({
      ok: true,
      value: { instructions: { updated_at: '2026-11-20T10:00:00Z' } },
    });
    expect(await registry.run('update_instructions', ctx, { client_id: CLIENT, body: '' })).toMatchObject({ ok: true });
    expect(ctx.audit).toHaveBeenCalledWith('update_instructions', CLIENT);
  });
});

describe('set_client_tags, update_client_profile and set_client_phase: the functions answer, and the answers are read', () => {
  it('sets the tags through the function, and refuses another coach’s client with its message', async () => {
    const ok = stubSupabase();
    const ctx = context(ok.supabase);
    expect(await registry.run('set_client_tags', ctx, { client_id: CLIENT, tags: ['vip'] })).toEqual({ ok: true, value: { tags: ['vip'] } });
    expect(ok.rpcCalls).toEqual([{ name: 'replace_client_tags', args: { p_client_id: CLIENT, p_tags: ['vip'] } }]);
    expect(ctx.audit).toHaveBeenCalledWith('set_client_tags', CLIENT);

    const refused = stubSupabase({ rpc: { replace_client_tags: { data: null, error: { message: 'not_found' } } } });
    expect(await registry.run('set_client_tags', context(refused.supabase), { client_id: CLIENT, tags: [] })).toEqual({
      ok: false,
      code: 'not_found',
      message: 'That client could not be found.',
    });
  });

  it('changes the profile through the function, with the email cleared by null', async () => {
    const stub = stubSupabase();
    const ctx = context(stub.supabase);
    expect(await registry.run('update_client_profile', ctx, { client_id: CLIENT, name: 'Client One', contact_email: null })).toMatchObject({ ok: true });
    expect(stub.rpcCalls[0]).toEqual({
      name: 'update_client_profile',
      args: { p_client_id: CLIENT, p_name: 'Client One', p_contact_email: null },
    });
    expect(await registry.run('update_client_profile', ctx, { client_id: CLIENT, name: 'Client One', contact_email: 'not-an-email' })).toMatchObject({
      ok: false,
      code: 'invalid_input',
    });
  });

  it('moves a client to a phase, or to no phase, through the function', async () => {
    const stub = stubSupabase();
    const ctx = context(stub.supabase);
    expect(await registry.run('set_client_phase', ctx, { client_id: CLIENT, phase_id: PHASE, note: 'Starting' })).toMatchObject({ ok: true });
    expect(await registry.run('set_client_phase', ctx, { client_id: CLIENT, phase_id: null })).toMatchObject({ ok: true });
    expect(stub.rpcCalls.map((call) => call.args)).toEqual([
      { p_client_id: CLIENT, p_phase_id: PHASE, p_note: 'Starting' },
      { p_client_id: CLIENT, p_phase_id: null, p_note: null },
    ]);
    expect(ctx.audit).toHaveBeenCalledWith('set_client_phase', CLIENT);
  });

  it('refuses a phase that is not in the account, with one message for the client and the phase', async () => {
    const stub = stubSupabase({ rpc: { set_client_program_phase: { data: null, error: { message: 'not_found' } } } });
    expect(await registry.run('set_client_phase', context(stub.supabase), { client_id: CLIENT, phase_id: PHASE })).toEqual({
      ok: false,
      code: 'not_found',
      message: 'That client or phase could not be found.',
    });
  });
});

describe('update_phase and set_intake_profile_field', () => {
  it('renames a phase, refuses a name another phase has, and refuses an empty change', async () => {
    const renamed = stubSupabase({ tables: { phases: { data: { id: PHASE }, error: null } } });
    expect(await registry.run('update_phase', context(renamed.supabase), { phase_id: PHASE, name: 'Foundations' })).toEqual({
      ok: true,
      value: { phase: { id: PHASE } },
    });
    const clash = stubSupabase({ tables: { phases: { data: null, error: { message: 'duplicate', code: '23505' } } } });
    expect(await registry.run('update_phase', context(clash.supabase), { phase_id: PHASE, name: 'Build' })).toEqual({
      ok: false,
      code: 'invalid_input',
      message: 'Another phase already has that name.',
    });
    expect(await registry.run('update_phase', context(renamed.supabase), { phase_id: PHASE })).toMatchObject({ ok: false, code: 'invalid_input' });
    expect(await registry.run('update_phase', context(renamed.supabase), { phase_id: PHASE, color: '#zzzzzz' })).toMatchObject({
      ok: false,
      code: 'invalid_input',
    });
  });

  it('maps only an intake question, and refuses a question on a check-in form', async () => {
    const intake = stubSupabase({ tables: { form_questions: { data: { id: QUESTION, forms: { type: 'questionnaire' } }, error: null } } });
    const ctx = context(intake.supabase);
    expect(await registry.run('set_intake_profile_field', ctx, { question_id: QUESTION, profile_field: 'goal' })).toEqual({
      ok: true,
      value: { question_id: QUESTION, profile_field: 'goal' },
    });
    expect(ctx.audit).toHaveBeenCalledWith('set_intake_profile_field', null);

    const checkIn = stubSupabase({ tables: { form_questions: { data: { id: QUESTION, forms: { type: 'check_in' } }, error: null } } });
    expect(await registry.run('set_intake_profile_field', context(checkIn.supabase), { question_id: QUESTION, profile_field: 'goal' })).toEqual({
      ok: false,
      code: 'invalid_input',
      message: 'Only questions on an intake form can fill a profile field.',
    });

    const missing = stubSupabase({ tables: { form_questions: { data: null, error: null } } });
    expect(await registry.run('set_intake_profile_field', context(missing.supabase), { question_id: QUESTION, profile_field: null })).toMatchObject({
      ok: false,
      code: 'not_found',
    });
  });

  it('refuses a name, an email or a birth date as an intake field: only goal and timezone are offered', async () => {
    const stub = stubSupabase();
    for (const field of ['name', 'contact_email', 'birth_date']) {
      expect(await registry.run('set_intake_profile_field', context(stub.supabase), { question_id: QUESTION, profile_field: field })).toMatchObject({
        ok: false,
        code: 'invalid_input',
      });
    }
  });
});

describe('list_phases', () => {
  it('lists the phases in order and writes no audit row', async () => {
    const { supabase } = stubSupabase({ tables: { phases: { data: [{ id: PHASE, name: 'Start', position: 0, description: null, color: '#0f766e' }], error: null } } });
    const ctx = context(supabase);
    expect(await registry.run('list_phases', ctx, {})).toEqual({
      ok: true,
      value: { phases: [{ id: PHASE, name: 'Start', position: 0, description: null, color: '#0f766e' }] },
    });
    expect(ctx.audit).not.toHaveBeenCalled();
  });
});

describe('the schema additions', () => {
  it('a nullable field takes null, a list takes up to its limit, and a date must be a real date', () => {
    expect(schema.nullable(schema.string({ min: 1, max: 3 })).parse(null)).toEqual({ ok: true, value: null });
    expect(schema.list(schema.string({ min: 1, max: 3 }), { max: 2 }).parse(['a', 'b', 'c'])).toMatchObject({ ok: false });
    expect(schema.list(schema.string({ min: 1, max: 3 }), { max: 2 }).parse(['a', 'b'])).toEqual({ ok: true, value: ['a', 'b'] });
    expect(schema.isoDate().parse('2026-02-30')).toMatchObject({ ok: false });
    expect(schema.isoDate().parse('2026-11-20')).toEqual({ ok: true, value: '2026-11-20' });
  });
});
