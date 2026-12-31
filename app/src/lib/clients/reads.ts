import type { SupabaseClient } from '@supabase/supabase-js';

// Read-only queries for the list_clients and get_client tools. They run through the coach's own session, so RLS keeps
// every row to the coach's account, exactly as on the pages. Nothing here writes. Contact details, the join code and
// the import ids are not selected.

export type ClientRow = {
  id: string;
  name: string;
  status: string;
  phase: string | null;
  checkin_day: string | null;
  checkin_every_weeks: number | null;
  joined_at: string | null;
};

export type ClientHistory = {
  check_ins: number;
  intakes: number;
  photos: number;
  programs: number;
  meal_plans: number;
  weight_measurements: number;
};

export type ClientReads = {
  listClients(): Promise<ClientRow[]>;
  getClient(id: string): Promise<(ClientRow & { history: ClientHistory }) | null>;
};

const CLIENT_COLUMNS = 'id, name, status, phase, checkin_day, checkin_every_weeks, joined_at';

// How many rows of one table belong to this client, with extra filters such as kind = 'check_in'.
async function countRows(
  supabase: SupabaseClient,
  table: string,
  clientId: string,
  filters: Record<string, string> = {},
): Promise<number> {
  let query = supabase.from(table).select('id', { count: 'exact', head: true }).eq('client_id', clientId);
  for (const [column, value] of Object.entries(filters)) query = query.eq(column, value);
  const { count, error } = await query;
  if (error) throw new Error(`count_failed:${table}`);
  return count ?? 0;
}

export function clientReads(supabase: SupabaseClient): ClientReads {
  return {
    async listClients() {
      const { data, error } = await supabase.from('clients').select(CLIENT_COLUMNS).order('name');
      if (error) throw new Error('clients_read_failed');
      return (data ?? []) as ClientRow[];
    },

    async getClient(id) {
      const { data, error } = await supabase.from('clients').select(CLIENT_COLUMNS).eq('id', id).maybeSingle();
      if (error) throw new Error('client_read_failed');
      if (!data) return null;
      const history: ClientHistory = {
        check_ins: await countRows(supabase, 'imported_submissions', id, { kind: 'check_in' }),
        intakes: await countRows(supabase, 'imported_submissions', id, { kind: 'intake' }),
        photos: await countRows(supabase, 'check_in_media', id, { kind: 'photo' }),
        programs: await countRows(supabase, 'programs', id),
        meal_plans: await countRows(supabase, 'meal_plans', id),
        weight_measurements: await countRows(supabase, 'body_metrics', id, { metric: 'weight' }),
      };
      return { ...(data as ClientRow), history };
    },
  };
}
