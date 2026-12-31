import type { PGlite } from '@electric-sql/pglite';
import type { ImportReader, RpcCall } from '@/lib/import/types';
import { run } from '../rls/harness';

type Row = Record<string, unknown>;
type MatchIndex = { clients: Row[]; supplements: Row[]; habit_answers: Row[]; coach_notes: Row[] };

function optionalText(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

// The importer's reader and RPC over PGlite, as one user (the coach). Same calls the app makes through the API. The
// matching index comes from import_match_index(), as in the app: the session cannot read the import identifiers directly.
export function pgReader(db: PGlite, userId: string, accountId: string): ImportReader {
  // Read fresh on every call, as the app's reader does: runImport reads the index again after the apply.
  const matchIndex = async (): Promise<MatchIndex> => {
    const result = await run<{ result: MatchIndex }>(db, userId, 'select public.import_match_index($1) as result', [accountId]);
    if (result.error) throw new Error(result.error);
    return result.rows[0].result;
  };
  return {
    async clients() {
      const { clients } = await matchIndex();
      return clients.map((row) => ({
        id: String(row.id),
        import_source: optionalText(row.import_source),
        external_id: optionalText(row.external_id),
        email: optionalText(row.contact_email),
        status: row.status as 'invited' | 'active' | 'imported',
      }));
    },
    async exerciseNames() {
      const result = await run<{ name: string }>(db, userId, 'select name from public.exercises where account_id = $1 or account_id is null', [accountId]);
      if (result.error) throw new Error(result.error);
      return result.rows.map((row) => row.name);
    },
    async forms() {
      const result = await run<{ id: string; title: string; type: string }>(db, userId, 'select id, title, type from public.forms where account_id = $1', [accountId]);
      if (result.error) throw new Error(result.error);
      return result.rows;
    },
    async foods() {
      const result = await run<{ id: string; name: string }>(db, userId, 'select id, name from public.foods', []);
      if (result.error) throw new Error(result.error);
      return result.rows;
    },
    async foodAliases() {
      const result = await run<{ alias: string; food_id: string }>(db, userId, 'select alias, food_id from public.food_aliases where account_id = $1', [accountId]);
      if (result.error) throw new Error(result.error);
      return result.rows;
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

// The RPC names map to SQL. The primary error message is kept (the part before " [code]").
export function pgRpc(db: PGlite, userId: string): RpcCall {
  return async (name, args) => {
    let sql: string;
    let params: unknown[];
    if (name === 'import_apply') {
      sql = 'select public.import_apply($1::uuid, $2::text, $3::text, $4::jsonb, $5::boolean, $6::text[]) as result';
      params = [args.p_account, args.p_source, args.p_file_name, JSON.stringify(args.p_payload), args.p_coach_confirmed, args.p_allow_under18];
    } else if (name === 'import_rollback') {
      sql = 'select public.import_rollback($1::uuid) as result';
      params = [args.p_batch];
    } else if (name === 'import_media_record') {
      sql = 'select public.import_media_record($1::uuid, $2::uuid, $3::text, $4::text, $5::text, $6::text, $7::text, $8::int, $9::int) as result';
      params = [args.p_account, args.p_batch, args.p_source, args.p_check_in_external_id, args.p_media_external_id, args.p_storage_path, args.p_mime_type, args.p_size_bytes, args.p_row];
    } else if (name === 'import_save_report') {
      sql = 'select public.import_save_report($1::uuid, $2::jsonb) as result';
      params = [args.p_batch, JSON.stringify(args.p_report)];
    } else {
      sql = 'select public.import_media_paths($1::uuid) as result';
      params = [args.p_batch];
    }
    const result = await run<{ result: unknown }>(db, userId, sql, params);
    if (result.error) {
      return { data: null, error: { message: result.error.split(' [')[0] } };
    }
    return { data: result.rows[0].result, error: null };
  };
}
