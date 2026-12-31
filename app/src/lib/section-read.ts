// Each imported section reads its own query. A read that fails makes only that section unavailable, so the rest of the
// client page still renders. The message from the database can carry values, so only the error code is read.

export const SECTION_UNAVAILABLE = 'This section is not available yet.';

export type ReadError = { code?: string | null; message?: string | null };

export type SectionFailure = 'missing_column' | 'missing_table' | 'query_failed';

// 42703 is an undefined column, 42P01 an undefined table and PGRST205 a table missing from the API's schema cache.
// Anything else, including an error with no code, is a plain failed query.
export function sectionFailure(error: ReadError): SectionFailure {
  if (error.code === '42703') return 'missing_column';
  if (error.code === '42P01' || error.code === 'PGRST205') return 'missing_table';
  return 'query_failed';
}

export type SectionRead<T> = { ok: true; rows: T[] } | { ok: false; failure: SectionFailure };

// The rows of one query, or the reason it failed. It does not throw: a failed read is a value the page can show.
export function readSection<T>(result: { data: unknown; error: ReadError | null }): SectionRead<T> {
  if (result.error) return { ok: false, failure: sectionFailure(result.error) };
  return { ok: true, rows: (result.data ?? []) as T[] };
}
