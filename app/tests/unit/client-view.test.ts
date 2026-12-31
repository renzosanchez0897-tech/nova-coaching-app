import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import { NextRequest } from 'next/server';
import { describe, expect, it, vi } from 'vitest';
import { appPathname, CLIENT_VIEW_HEADER, clientViewHref, clientViewStart, parseClientViewPath } from '@/lib/client-view/paths';
import { ClientViewRefusal, readOnlyClient } from '@/lib/client-view/read-only-client';

vi.mock('@supabase/ssr', () => ({ createServerClient: () => ({ auth: { getClaims: async () => ({ data: null, error: null }) } }) }));
vi.mock('@/lib/supabase/config', () => ({ getSupabaseConfig: () => ({ url: 'http://db.test', anonKey: 'anon' }) }));
const { proxy } = await import('@/proxy');

const CLIENT = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const WORKOUT = '33333333-3333-4333-8333-333333333333';

describe('Client view addresses', () => {
  it('turns a link of the client app into the same page of the client being viewed', () => {
    expect(clientViewHref(CLIENT, '/app/diet?date=2026-12-29&menu=1')).toBe(`/client-view/${CLIENT}/diet?date=2026-12-29&menu=1`);
    expect(clientViewHref(CLIENT, `/app/workouts/${WORKOUT}/log?mode=guided`)).toBe(`/client-view/${CLIENT}/workouts/${WORKOUT}/log?mode=guided`);
  });

  it('does not show the pages that stay with the client, or anything outside the client app', () => {
    for (const href of ['/app/settings', '/app/privacy', '/app/notifications', '/app/labs', '/app/documents', '/coach', '/app', '/app/home/../settings', 'https://example.com/app/home']) {
      expect(clientViewHref(CLIENT, href), href).toBeNull();
    }
    expect(parseClientViewPath('/client-view/not-an-id/home')).toBeNull();
    expect(parseClientViewPath(`/client-view/${CLIENT}`)).toBeNull();
  });

  it('gives the client app its own path back, so its tabs light up', () => {
    expect(appPathname(`/client-view/${CLIENT}/diet`)).toBe('/app/diet');
    expect(appPathname('/app/diet')).toBe('/app/diet');
  });

  it('opens on the page that matches the coach tab, else on Home', () => {
    expect(clientViewStart(`/coach/clients/${CLIENT}/nutrition`)).toBe('/app/diet');
    expect(clientViewStart(`/coach/clients/${CLIENT}/training`)).toBe('/app/workouts');
    for (const tab of ['', '/nutrition', '/training', '/check-ins', '/forms', '/habits', '/supplements', '/messages', '/goals', '/notes']) {
      expect(clientViewHref(CLIENT, clientViewStart(`/coach/clients/${CLIENT}${tab}`)), tab).not.toBeNull();
    }
    expect(clientViewStart(`/coach/clients/${CLIENT}`)).toBe('/app/home');
  });
});

describe('the proxy', () => {
  const call = (path: string, init?: { method?: string; headers?: Record<string, string> }) => proxy(new NextRequest(`http://nova.test${path}`, init));
  const passedOn = (response: Response) => response.headers.get(`x-middleware-request-${CLIENT_VIEW_HEADER}`);

  it('serves the real client page and names the client', async () => {
    const response = await call(`/client-view/${CLIENT}/diet?date=2026-12-29`);
    expect(response.headers.get('x-middleware-rewrite')).toBe('http://nova.test/app/diet?date=2026-12-29');
    expect(passedOn(response)).toBe(CLIENT);
    expect(response.headers.get('content-security-policy')).toBe("frame-ancestors 'self'");
  });

  it('refuses everything but reading', async () => {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) expect((await call(`/client-view/${CLIENT}/diet`, { method })).status, method).toBe(405);
  });

  it('has no page for the ones that stay with the client', async () => {
    expect((await call(`/client-view/${CLIENT}/settings`)).status).toBe(404);
  });

  it('removes the header when it is sent from outside, and still lets the app save elsewhere', async () => {
    for (const method of ['GET', 'POST']) {
      const response = await call('/app/diet', { method, headers: { [CLIENT_VIEW_HEADER]: CLIENT, 'x-kept': 'yes' } });
      expect(response.status).toBe(200);
      expect(passedOn(response)).toBeNull();
      expect(response.headers.get('x-middleware-override-headers')).not.toContain(CLIENT_VIEW_HEADER);
      expect(response.headers.get('x-middleware-request-x-kept')).toBe('yes');
    }
  });
});

// A stand-in for the database client that writes down every step of a query.
function recorder() {
  const queries: { table: string; steps: [string, ...unknown[]][] }[] = [];
  const raw = {
    from(table: string) {
      const steps: [string, ...unknown[]][] = [];
      queries.push({ table, steps });
      const query: unknown = new Proxy(
        {},
        {
          get(_target, step: string) {
            if (step === 'then') return (done: (value: unknown) => void) => done({ data: null, error: null });
            return (...args: unknown[]) => {
              steps.push([step, ...args]);
              return query;
            };
          },
        },
      );
      return query;
    },
    rpc: () => {
      throw new Error('The real function must not be called.');
    },
    storage: { from: () => ({ list: async (folder: string) => ({ data: folder }), createSignedUrl: async (path: string) => ({ data: path }) }) },
  };
  return { queries, view: readOnlyClient(raw as unknown as SupabaseClient, CLIENT) };
}

// Every table and function the pages of Client view read, found by following their imports.
function readsOfClientViewPages(): { tables: Set<string>; functions: Set<string> } {
  const pages = ['home', 'plans', 'workouts', 'workouts/[id]/log', 'diet', 'checkin', 'daily-log', 'today', 'progress', 'messages'];
  const queue = [...pages.map((page) => `src/app/app/${page}/page.tsx`), 'src/app/app/layout.tsx'];
  const seen = new Set<string>();
  const found = { tables: new Set<string>(), functions: new Set<string>() };
  // The sign-in check uses the coach's own client on purpose, and the actions are saves, which never get past the proxy.
  const skip = /lib\/session\.ts$|lib\/client-view\/|_actions\/|supabase\/server\.ts$|\/forms\/\[id\]\/page/;
  while (queue.length > 0) {
    const file = queue.pop() as string;
    if (seen.has(file) || skip.test(file)) continue;
    seen.add(file);
    const text = readFileSync(file, 'utf8');
    for (const match of text.matchAll(/\.(from|rpc)\(\s*'([\w-]+)'/g)) (match[1] === 'from' ? found.tables : found.functions).add(match[2]);
    for (const [, from] of text.matchAll(/from '([^']+)'/g)) {
      const base = from.startsWith('@/') ? join('src', from.slice(2)) : from.startsWith('.') ? normalize(join(dirname(file), from)) : null;
      const path = base && ['.tsx', '.ts', '/index.ts', ''].map((end) => base + end).find((name) => existsSync(name) && statSync(name).isFile());
      if (path && /\.tsx?$/.test(path)) queue.push(path);
    }
  }
  return found;
}

describe('the database client of Client view', () => {
  const { tables, functions } = readsOfClientViewPages();
  // The same for every client of the coach, so not tied to one.
  const shared = ['accounts', 'forms', 'form_questions'];
  // Read only in a client's own session (see the pages).
  const ownSessionOnly = ['notifications', 'profiles'];

  it('finds the reads of the client pages', () => {
    expect(tables.size).toBeGreaterThan(15);
    expect(functions.size).toBeGreaterThan(5);
  });

  it('ties every table those pages read to the one client', () => {
    for (const table of [...tables].filter((name) => !ownSessionOnly.includes(name))) {
      const { queries, view } = recorder();
      view.from(table).select('id');
      const filters = queries[0].steps.filter(([step]) => step === 'eq');
      if (shared.includes(table)) expect(filters, table).toEqual([]);
      else {
        expect(filters, table).toHaveLength(1);
        expect(filters[0][1], table).toMatch(table === 'clients' ? /^id$/ : /(^|\.)client_id$/);
        expect(filters[0][2], table).toBe(CLIENT);
      }
    }
  });

  it('answers every database function those pages call without calling the real one', async () => {
    for (const name of functions) {
      const { queries, view } = recorder();
      await expect(Promise.resolve(view.rpc(name, { p_on: '2026-12-29' })), name).resolves.toMatchObject({ error: null });
      for (const { table, steps } of queries) {
        const tied = steps.some(([step, column, value]) => step === 'eq' && /(^|\.)client_id$/.test(String(column)) && value === CLIENT);
        expect(tied || shared.includes(table), `${name} reads ${table}`).toBe(true);
        expect(steps.map(([step]) => step).filter((step) => ['insert', 'update', 'upsert', 'delete'].includes(step))).toEqual([]);
      }
    }
  });

  it('refuses a table or a function it does not know', async () => {
    const { view } = recorder();
    for (const table of ['notifications', 'memberships', 'client_notes', 'constructor']) expect(() => view.from(table).select('id'), table).toThrow(ClientViewRefusal);
    for (const name of ['send_message', 'delete_client', 'toString']) expect(() => view.rpc(name), name).toThrow(ClientViewRefusal);
    await expect((async () => view.rpc('my_habit_items', { p_on: '2026-12-29),client_id.neq.x' }))()).rejects.toThrow(ClientViewRefusal);
  });

  it('refuses every write', () => {
    const { queries, view } = recorder();
    const table = view.from('set_logs');
    expect(() => table.insert({})).toThrow(ClientViewRefusal);
    expect(() => table.upsert({})).toThrow(ClientViewRefusal);
    expect(() => table.update({})).toThrow(ClientViewRefusal);
    expect(() => table.delete()).toThrow(ClientViewRefusal);
    expect(queries).toEqual([]);
  });

  it('opens only this client\'s photo folder', async () => {
    const files = recorder().view.storage.from('client-media');
    await expect(files.list(`account/${CLIENT}/profile`)).resolves.toBeTruthy();
    expect(() => files.list(`account/${OTHER}/profile`)).toThrow(ClientViewRefusal);
    expect(() => files.createSignedUrl(`account/${CLIENT}/../${OTHER}/a.jpg`, 60)).toThrow(ClientViewRefusal);
    expect(() => recorder().view.storage.from('client-labs')).toThrow(ClientViewRefusal);
  });
});
