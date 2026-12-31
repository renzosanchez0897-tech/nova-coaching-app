import type { SupabaseClient } from '@supabase/supabase-js';

// A stand-in for the Supabase client, with only what the MCP reads use: select, eq, order, maybeSingle, head counts,
// sign-in and the signed-in user. Rows are plain objects. A select keeps only the columns it names, as PostgREST does.

type Row = Record<string, unknown>;

export type FakeOptions = {
  tables?: Record<string, Row[]>;
  // Tables whose every query answers with an error.
  failing?: string[];
  signIn?: 'ok' | 'fail';
  user?: { id: string; email: string };
};

export type FakeQuery = { table: string; columns: string; filters: Record<string, unknown> };

export type FakeClient = SupabaseClient & {
  signInCalls: { email: string; password: string }[];
  queries: FakeQuery[];
};

function project(row: Row, columns: string): Row {
  if (columns === '*') return row;
  const names = columns.split(',').map((name) => name.trim());
  return Object.fromEntries(names.filter((name) => name in row).map((name) => [name, row[name]]));
}

function queryBuilder(rows: Row[], table: string, failing: boolean, queries: FakeQuery[]) {
  const filters: Record<string, unknown> = {};
  let columns = '*';
  let headOnly = false;
  let matching = rows;
  const record = () => queries.push({ table, columns, filters: { ...filters } });
  const api = {
    select(selected: string, options?: { head?: boolean }) {
      columns = selected;
      headOnly = options?.head === true;
      return api;
    },
    eq(column: string, value: unknown) {
      filters[column] = value;
      matching = matching.filter((row) => row[column] === value);
      return api;
    },
    order() {
      return api;
    },
    async maybeSingle() {
      record();
      if (failing) return { data: null, error: { code: 'XX000', message: 'failing table' } };
      const first = matching[0];
      return { data: first ? project(first, columns) : null, error: null };
    },
    then(resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) {
      record();
      const result = failing
        ? { data: null, count: null, error: { code: 'XX000', message: 'failing table' } }
        : { data: headOnly ? null : matching.map((row) => project(row, columns)), count: matching.length, error: null };
      return Promise.resolve(result).then(resolve, reject);
    },
  };
  return api;
}

export function fakeClient(options: FakeOptions = {}): FakeClient {
  const signInCalls: FakeClient['signInCalls'] = [];
  const queries: FakeClient['queries'] = [];
  const user = options.user ?? { id: 'user-1', email: 'coach@example.test' };
  const client = {
    auth: {
      async signInWithPassword(credentials: { email: string; password: string }) {
        signInCalls.push(credentials);
        if (options.signIn === 'fail') return { data: { session: null }, error: { message: 'Invalid login credentials' } };
        return { data: { session: {} }, error: null };
      },
      async getUser() {
        return { data: { user }, error: null };
      },
    },
    from(table: string) {
      return queryBuilder(options.tables?.[table] ?? [], table, options.failing?.includes(table) ?? false, queries);
    },
    signInCalls,
    queries,
  };
  return client as unknown as FakeClient;
}
