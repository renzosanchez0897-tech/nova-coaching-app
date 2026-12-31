import type { createClient } from '@/lib/supabase/server';
import { ImportReadError } from './db-errors';
import type { ExistingClient, ImportReader, RpcCall } from './types';

// The importer's reads and calls through the coach's session. RLS decides what comes back.
export type SupabaseServerClient = Awaited<ReturnType<typeof createClient>>;

type Row = Record<string, unknown>;

function rows(data: unknown): Row[] {
  return Array.isArray(data) ? (data as Row[]) : [];
}

function optionalText(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

// The matching index: one owner-only call, shared by the four reads that use it. The session cannot read the import
// identifiers on clients directly (20261119160000), so the index is the way the import reads them.
type MatchIndex = { clients: Row[]; supplements: Row[]; habit_answers: Row[]; coach_notes: Row[] };

export function supabaseImportReader(supabase: SupabaseServerClient, accountId: string): ImportReader {
  // Read fresh on every call: runImport reads the index again after the apply, so nothing is kept between calls.
  const matchIndex = (): Promise<MatchIndex> => loadMatchIndex(supabase, accountId);
  return {
    async clients() {
      const { clients } = await matchIndex();
      return clients.map((row): ExistingClient => ({
        id: String(row.id),
        import_source: optionalText(row.import_source),
        external_id: optionalText(row.external_id),
        email: optionalText(row.contact_email),
        status: row.status === 'active' || row.status === 'invited' ? row.status : 'imported',
      }));
    },
    async exerciseNames() {
      const { data, error } = await supabase.from('exercises').select('name').or(`account_id.eq.${accountId},account_id.is.null`);
      if (error) throw new ImportReadError('exercises', error);
      return rows(data).map((row) => String(row.name));
    },
    async forms() {
      const { data, error } = await supabase.from('forms').select('id, title, type').eq('account_id', accountId);
      if (error) throw new ImportReadError('forms', error);
      return rows(data).map((row) => ({ id: String(row.id), title: String(row.title), type: String(row.type) }));
    },
    async foods() {
      // Imports match the starter foods only, not a coach's own foods.
      const { data, error } = await supabase.from('foods').select('id, name').is('owner_account_id', null);
      if (error) throw new ImportReadError('foods', error);
      return rows(data).map((row) => ({ id: String(row.id), name: String(row.name) }));
    },
    async foodAliases() {
      const { data, error } = await supabase.from('food_aliases').select('alias, food_id').eq('account_id', accountId);
      if (error) throw new ImportReadError('food_aliases', error);
      return rows(data).map((row) => ({ alias: String(row.alias), food_id: String(row.food_id) }));
    },
    async supplements() {
      const { supplements } = await matchIndex();
      return supplements.map((row) => ({
        id: String(row.id),
        name: String(row.name),
        import_source: optionalText(row.import_source),
        external_id: optionalText(row.external_id),
      }));
    },
    async coachNotes() {
      const { coach_notes } = await matchIndex();
      return coach_notes.map((row) => ({
        client_id: String(row.client_id),
        body: String(row.body),
        import_source: optionalText(row.import_source),
        external_id: optionalText(row.external_id),
      }));
    },
    async habitAnswers() {
      const { habit_answers } = await matchIndex();
      return habit_answers.map((row) => ({
        client_id: String(row.client_id),
        log_date: String(row.log_date),
        question_text: String(row.question_text),
        import_source: optionalText(row.import_source),
        external_id: optionalText(row.external_id),
      }));
    },
  };
}

async function loadMatchIndex(supabase: SupabaseServerClient, accountId: string): Promise<MatchIndex> {
  const { data, error } = await supabase.rpc('import_match_index', { p_account: accountId });
  if (error) throw new ImportReadError('import_match_index', error);
  if (data === null || typeof data !== 'object') throw new ImportReadError('import_match_index', {});
  const value = data as Record<string, unknown>;
  return {
    clients: rows(value.clients),
    supplements: rows(value.supplements),
    habit_answers: rows(value.habit_answers),
    coach_notes: rows(value.coach_notes),
  };
}

export function supabaseRpc(supabase: SupabaseServerClient): RpcCall {
  return async (name, args) => {
    const { data, error } = await supabase.rpc(name, args);
    return { data, error: error ? { message: error.message } : null };
  };
}
