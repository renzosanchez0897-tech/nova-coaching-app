// Database errors arrive as plain objects ({ code, message, details, hint }), not Error instances.
// Next.js cannot show those in its error overlay, so the import page turns them into real Errors.

export type DatabaseError = { code?: string | null; message?: string | null };

// 42P01: undefined_table (Postgres). PGRST205: table not in the API schema cache (PostgREST).
const MISSING_TABLE_CODES = new Set(['42P01', 'PGRST205']);

export function isMissingTableError(error: DatabaseError): boolean {
  return MISSING_TABLE_CODES.has(error.code ?? '');
}

export function readableDatabaseError(error: DatabaseError, context: string): Error {
  return new Error(`${context} (code ${error.code ?? 'none'}): ${error.message ?? 'unknown database error'}`);
}

// A read the importer could not finish. The table name is what the coach needs to see when the check fails.
export class ImportReadError extends Error {
  readonly table: string;
  readonly code: string | null;

  constructor(table: string, error: DatabaseError) {
    super(`read_failed: ${table}`);
    this.name = 'ImportReadError';
    this.table = table;
    this.code = error.code ?? null;
  }
}

// What the import page shows when the check cannot read the database. Nothing is written in any of these cases.
export function importReadMessage(error: unknown): string {
  if (error instanceof ImportReadError && isMissingTableError({ code: error.code })) {
    return `The database has no ${error.table} table yet, so the check cannot run. Apply the latest migrations, then try again. Nothing was written.`;
  }
  if (error instanceof ImportReadError) {
    return `The check could not read ${error.table}. Nothing was written.`;
  }
  return 'The file could not be checked. Nothing was written.';
}
