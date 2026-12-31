import { describe, expect, it, vi } from 'vitest';
import { registry } from '@/lib/tools';
import type { ToolContext } from '@/lib/tools/types';
import { fakeClient } from '../mcp/fake-supabase';

const CLIENT_ONE = 'c0000000-0000-4000-8000-000000000001';
const CLIENT_TWO = 'c0000000-0000-4000-8000-000000000002';

const TABLES = {
  clients: [
    { id: CLIENT_ONE, name: 'Alpha Client', status: 'active', phase: 'build', checkin_day: 'mon', checkin_every_weeks: 1, joined_at: null, contact_email: 'private@example.test' },
    { id: CLIENT_TWO, name: 'Beta Client', status: 'invited', phase: null, checkin_day: null, checkin_every_weeks: null, joined_at: null, contact_email: null },
  ],
  imported_submissions: [{ id: 's1', client_id: CLIENT_ONE, kind: 'check_in' }],
};

function context(overrides: Partial<ToolContext> = {}): ToolContext {
  return {
    supabase: fakeClient({ tables: TABLES }),
    accountId: 'account-1',
    userId: 'user-1',
    role: 'owner',
    actor: 'user',
    features: [],
    audit: vi.fn(async () => undefined),
    ...overrides,
  };
}

describe('the client tools', () => {
  it('lists the clients with no contact details', async () => {
    const result = await registry.run('list_clients', context(), {});
    expect(result.ok).toBe(true);
    const value = (result as { value: { clients: Array<Record<string, unknown>> } }).value;
    expect(value.clients.map((client) => client.name)).toEqual(['Alpha Client', 'Beta Client']);
    expect(JSON.stringify(value)).not.toContain('private@example.test');
  });

  it('returns one client with its history counts, and null for an id that is not a client', async () => {
    const found = await registry.run('get_client', context(), { client_id: CLIENT_ONE });
    expect((found as { value: { client: { history: { check_ins: number } } } }).value.client.history.check_ins).toBe(1);
    const missing = await registry.run('get_client', context(), { client_id: '00000000-0000-4000-8000-0000000000ff' });
    expect(missing).toEqual({ ok: true, value: { client: null } });
  });

  it('refuses an id that is not a UUID before any query runs', async () => {
    const ctx = context();
    expect(await registry.run('get_client', ctx, { client_id: 'not-an-id' })).toMatchObject({ ok: false, code: 'invalid_input' });
    expect((ctx.supabase as unknown as { queries: unknown[] }).queries).toHaveLength(0);
  });

  it('searches the pages by name and the clients by name', async () => {
    const result = await registry.run('search_app', context(), { query: 'alpha' });
    expect(result).toEqual({ ok: true, value: { pages: [], clients: [{ id: CLIENT_ONE, name: 'Alpha Client' }] } });
    const pages = await registry.run('search_app', context(), { query: 'check' });
    expect((pages as { value: { pages: Array<{ href: string }> } }).value.pages.map((page) => page.href)).toContain('/coach/check-ins');
  });

  it('never lets a read tool write an audit row', async () => {
    const ctx = context();
    await registry.run('list_clients', ctx, {});
    expect(ctx.audit).not.toHaveBeenCalled();
  });
});
