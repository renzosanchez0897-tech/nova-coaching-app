import { describe, expect, it } from 'vitest';
import { clientReads } from '../../mcp/reads';
import { fakeClient } from './fake-supabase';

const CLIENT = {
  id: 'client-1',
  name: 'Fixture Client',
  status: 'active',
  phase: 'maintenance',
  checkin_day: 'Wednesday',
  checkin_every_weeks: 2,
  joined_at: '2026-01-05T10:00:00Z',
  // Columns the MCP must not read, even though the row has them.
  contact_email: 'private@example.test',
  join_code_hash: 'hash',
  import_source: 'old-platform',
  external_id: 'ext-1',
};

const TABLES = {
  clients: [CLIENT, { ...CLIENT, id: 'client-2', name: 'Other Client' }],
  imported_submissions: [
    { id: 's1', client_id: 'client-1', kind: 'check_in' },
    { id: 's2', client_id: 'client-1', kind: 'check_in' },
    { id: 's3', client_id: 'client-1', kind: 'intake' },
    { id: 's4', client_id: 'client-2', kind: 'check_in' },
  ],
  check_in_media: [
    { id: 'm1', client_id: 'client-1', kind: 'photo' },
    { id: 'm2', client_id: 'client-2', kind: 'photo' },
  ],
  programs: [{ id: 'p1', client_id: 'client-1' }],
  meal_plans: [],
  body_metrics: [
    { id: 'b1', client_id: 'client-1', metric: 'weight' },
    { id: 'b2', client_id: 'client-1', metric: 'waist' },
  ],
};

describe('listClients', () => {
  it('returns the clients with their status and check-in settings, and no contact or import columns', async () => {
    const reads = clientReads(fakeClient({ tables: TABLES }));
    const clients = await reads.listClients();
    expect(clients).toHaveLength(2);
    expect(clients[0]).toEqual({
      id: 'client-1',
      name: 'Fixture Client',
      status: 'active',
      phase: 'maintenance',
      checkin_day: 'Wednesday',
      checkin_every_weeks: 2,
      joined_at: '2026-01-05T10:00:00Z',
    });
    expect(JSON.stringify(clients)).not.toContain('private@example.test');
  });

  it('asks for only the allowed columns', async () => {
    const client = fakeClient({ tables: TABLES });
    await clientReads(client).listClients();
    expect(client.queries).toEqual([
      { table: 'clients', columns: 'id, name, status, phase, checkin_day, checkin_every_weeks, joined_at', filters: {} },
    ]);
  });

  it('throws when the clients cannot be read', async () => {
    await expect(clientReads(fakeClient({ tables: TABLES, failing: ['clients'] })).listClients()).rejects.toThrow('clients_read_failed');
  });
});

describe('getClient', () => {
  it('returns one client with the counts of its imported history', async () => {
    const client = await clientReads(fakeClient({ tables: TABLES })).getClient('client-1');
    expect(client).toMatchObject({ id: 'client-1', name: 'Fixture Client', phase: 'maintenance' });
    expect(client?.history).toEqual({
      check_ins: 2,
      intakes: 1,
      photos: 1,
      programs: 1,
      meal_plans: 0,
      weight_measurements: 1,
    });
  });

  it('returns null for a client that is not in this account, or does not exist', async () => {
    expect(await clientReads(fakeClient({ tables: TABLES })).getClient('no-such-client')).toBeNull();
  });

  it('throws when a count cannot be read, so the answer is never a silent zero', async () => {
    await expect(clientReads(fakeClient({ tables: TABLES, failing: ['programs'] })).getClient('client-1')).rejects.toThrow(
      'count_failed:programs',
    );
  });
});
