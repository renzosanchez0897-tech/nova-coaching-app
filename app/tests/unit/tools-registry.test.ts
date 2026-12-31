import { describe, expect, it, vi } from 'vitest';
import { createRegistry, registryProblems } from '@/lib/tools/registry';
import { schema } from '@/lib/tools/schema';
import type { ToolContext, ToolDef } from '@/lib/tools/types';
import { fakeClient } from '../mcp/fake-supabase';

const DESCRIPTION = 'A test tool. It is written to explain when to use it, what it returns and what it changes.';

function tool(overrides: Partial<ToolDef<{ n: number }, { doubled: number }>> = {}): ToolDef<{ n: number }, { doubled: number }> {
  return {
    name: 'double_number',
    title: 'Double',
    description: DESCRIPTION,
    domain: 'help',
    effect: 'read',
    roles: ['owner', 'coach'],
    input: schema.object<{ n: number }>({ n: schema.integer({ min: 0, max: 100 }) }),
    run: async (_ctx, input) => ({ doubled: input.n * 2 }),
    ...overrides,
  };
}

function context(overrides: Partial<ToolContext> = {}): ToolContext {
  return {
    supabase: fakeClient(),
    accountId: 'account-1',
    userId: 'user-1',
    role: 'coach',
    actor: 'user',
    features: [],
    audit: vi.fn(async () => undefined),
    ...overrides,
  };
}

describe('registry checks', () => {
  it('passes a sound set of tools', () => {
    expect(registryProblems([tool()])).toEqual([]);
  });

  it('refuses two tools with the same name, a name that is not snake_case, and a short description', () => {
    expect(registryProblems([tool(), tool()]).join(' ')).toContain('used twice');
    expect(registryProblems([tool({ name: 'DoubleNumber' })]).join(' ')).toContain('snake_case');
    expect(registryProblems([tool({ description: 'too short' })]).join(' ')).toContain('too short');
  });

  it('refuses a send or destructive tool without a confirm field', () => {
    const send = tool({ name: 'send_thing', effect: 'send' });
    expect(registryProblems([send]).join(' ')).toContain('must take a confirm field');
    const confirmed = tool({
      name: 'send_thing',
      effect: 'send',
      input: schema.object<{ n: number; confirm: boolean }>({ n: schema.integer({ min: 0, max: 1 }), confirm: schema.boolean() }),
    });
    expect(registryProblems([confirmed])).toEqual([]);
  });

  it('will not build a registry from a faulty set', () => {
    expect(() => createRegistry([tool({ description: 'short' })])).toThrow('too short');
  });
});

describe('running a tool', () => {
  const registry = createRegistry([tool()]);

  it('runs a read tool with a valid input and does not audit it', async () => {
    const ctx = context();
    const result = await registry.run('double_number', ctx, { n: 4 });
    expect(result).toEqual({ ok: true, value: { doubled: 8 } });
    expect(ctx.audit).not.toHaveBeenCalled();
  });

  it('refuses an unknown tool', async () => {
    expect(await registry.run('nope', context(), {})).toMatchObject({ ok: false, code: 'unknown_tool' });
  });

  it('refuses a role that is not allowed to run the tool', async () => {
    const owners = createRegistry([tool({ roles: ['owner'] })]);
    expect(await owners.run('double_number', context({ role: 'coach' }), { n: 1 })).toMatchObject({ ok: false, code: 'forbidden' });
  });

  it('refuses a tool whose feature switch is off, and runs it once the switch is on', async () => {
    const gated = createRegistry([tool({ feature: 'league' })]);
    expect(await gated.run('double_number', context({ features: [] }), { n: 1 })).toMatchObject({ ok: false, code: 'feature_off' });
    expect(await gated.run('double_number', context({ features: ['league'] }), { n: 1 })).toEqual({ ok: true, value: { doubled: 2 } });
  });

  it('refuses an input that does not match the schema, with the reason', async () => {
    expect(await registry.run('double_number', context(), { n: 500 })).toEqual({
      ok: false,
      code: 'invalid_input',
      message: 'n: Must be between 0 and 100.',
    });
    expect(await registry.run('double_number', context(), { n: 1, extra: 2 })).toMatchObject({ ok: false, code: 'invalid_input' });
  });

  it('refuses a send tool that is not confirmed, and runs it once confirmed', async () => {
    const send: ToolDef<{ n: number; confirm?: boolean }, { sent: number }> = {
      name: 'send_thing',
      title: 'Send',
      description: DESCRIPTION,
      domain: 'messaging',
      effect: 'send',
      roles: ['owner', 'coach'],
      input: schema.object<{ n: number; confirm?: boolean }>({ n: schema.integer({ min: 0, max: 9 }), confirm: schema.optional(schema.boolean()) }),
      run: async (_ctx, input) => ({ sent: input.n }),
    };
    const sending = createRegistry([send]);
    expect(await sending.run('send_thing', context(), { n: 1 })).toMatchObject({ ok: false, code: 'confirmation_required' });
    expect(await sending.run('send_thing', context(), { n: 1, confirm: false })).toMatchObject({ ok: false, code: 'confirmation_required' });
    expect(await sending.run('send_thing', context(), { n: 1, confirm: true })).toEqual({ ok: true, value: { sent: 1 } });
  });

  it('gives a fixed message when a tool throws, and never the error text', async () => {
    const broken = createRegistry([tool({ run: async () => { throw new Error('secret value from a file'); } })]);
    const result = await broken.run('double_number', context(), { n: 1 });
    expect(result).toEqual({ ok: false, code: 'failed', message: 'The tool stopped unexpectedly. Nothing else was done.' });
    expect(JSON.stringify(result)).not.toContain('secret value');
  });

  it('audits a write after it runs, with the tool name', async () => {
    const write = tool({ name: 'set_thing', effect: 'write', run: async (_ctx, input) => ({ doubled: input.n }) });
    const ctx = context();
    const result = await createRegistry([write]).run('set_thing', ctx, { n: 2 });
    expect(result.ok).toBe(true);
    expect(ctx.audit).toHaveBeenCalledWith('set_thing', null);
  });

  it('does not report a write as done when its audit row cannot be written', async () => {
    const write = tool({ name: 'set_thing', effect: 'write', run: async () => ({ doubled: 1 }) });
    const ctx = context({ audit: vi.fn(async () => { throw new Error('audit_failed'); }) });
    expect(await createRegistry([write]).run('set_thing', ctx, { n: 1 })).toMatchObject({ ok: false, code: 'failed' });
  });

  it('lists only the tools a role and its features can see', () => {
    const owners = createRegistry([tool({ name: 'owner_only_tool', roles: ['owner'] }), tool({ name: 'gated_tool', feature: 'calendar' }), tool()]);
    expect(owners.visibleTo({ role: 'coach', features: [] }).map((t) => t.name)).toEqual(['double_number']);
    expect(owners.visibleTo({ role: 'owner', features: ['calendar'] }).map((t) => t.name)).toEqual(['owner_only_tool', 'gated_tool', 'double_number']);
  });
});
