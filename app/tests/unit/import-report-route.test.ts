import { beforeEach, describe, expect, it, vi } from 'vitest';

// The report download: owner only, a saved report only, and the two CSV files. The session and the database client are
// stand-ins, so the access rule is tested on its own.

const state = vi.hoisted(() => ({
  viewer: { isOwner: true, accountId: 'account-1', role: 'coach' },
  batch: null as null | { id: string; report: unknown },
  counts: [] as unknown[],
  countsError: false,
}));

vi.mock('@/lib/session', () => ({
  requireCoach: async () => state.viewer,
}));

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: state.batch, error: null }) }),
      }),
    }),
    rpc: async () => (state.countsError ? { data: null, error: { message: 'boom' } } : { data: state.counts, error: null }),
  }),
}));

import { GET } from '@/app/coach/import/[batchId]/report/route';

const BATCH = '11111111-2222-4333-8444-555555555555';

const SAVED = {
  version: 1,
  counts: {},
  clients: { new: 1, matched: 0 },
  matching: {},
  exercisesCreated: [],
  skipped: [{ file: 'body_metrics.csv', row: 4, code: 'bad_date', message: 'measured_on: must be a date.', clientExternalId: 'SC-009' }],
  photos: { uploaded: 0, failed: [] },
};

async function call(batchId: string, query = ''): Promise<Response> {
  const request = new Request(`http://localhost/coach/import/${batchId}/report${query}`);
  return GET(request, { params: Promise.resolve({ batchId }) });
}

beforeEach(() => {
  state.viewer = { isOwner: true, accountId: 'account-1', role: 'coach' };
  state.batch = { id: BATCH, report: SAVED };
  state.counts = [{ client_external_id: 'SC-009', client_name: 'Gamma', data_table: 'clients', logged_action: 'created', row_count: 1 }];
  state.countsError = false;
});

describe('who can download', () => {
  it('refuses a coach on the team with the owner message', async () => {
    state.viewer = { isOwner: false, accountId: 'account-1', role: 'coach' };
    const response = await call(BATCH);
    expect(response.status).toBe(403);
    expect(await response.text()).toContain('owner');
  });

  it('refuses a batch id that is not a UUID', async () => {
    const response = await call('not-a-uuid');
    expect(response.status).toBe(404);
  });

  it('answers not found for a batch the coach cannot see', async () => {
    state.batch = null;
    expect((await call(BATCH)).status).toBe(404);
  });

  it('says so when the batch has no saved report, instead of an empty file', async () => {
    state.batch = { id: BATCH, report: null };
    const response = await call(BATCH);
    expect(response.status).toBe(404);
    expect(await response.text()).toContain('No report was saved');
  });
});

describe('the two files', () => {
  it('the per-client file is CSV, with a byte-order mark, a download name, and no cache', async () => {
    const response = await call(BATCH);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(response.headers.get('content-disposition')).toBe(`attachment; filename="import-11111111-summary.csv"`);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const bytes = new Uint8Array(await response.arrayBuffer());
    expect(Array.from(bytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    const body = new TextDecoder().decode(bytes);
    expect(body).toContain('client_external_id,client_name,data,created,updated,skipped,failed');
    expect(body).toContain('SC-009,Gamma,Clients,1,0,0,0');
  });

  it('the problems file lists the skipped rows', async () => {
    const response = await call(BATCH, '?part=problems');
    expect(response.headers.get('content-disposition')).toBe(`attachment; filename="import-11111111-problems.csv"`);
    const body = await response.text();
    expect(body).toContain('skipped,body_metrics.csv,4,SC-009,bad_date,measured_on: must be a date.');
  });

  it('answers a database error with a plain message, not a partial file', async () => {
    state.countsError = true;
    const response = await call(BATCH);
    expect(response.status).toBe(500);
    expect(response.headers.get('content-type')).toBe('text/plain; charset=utf-8');
  });
});
