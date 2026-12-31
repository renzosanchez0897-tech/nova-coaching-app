import type { ApplyCounts } from './apply';
import { summarizePlan } from './review';
import type { CreatedExercise, ImportPlan, MatchCounts } from './types';

// The migration report. A run saves a SavedReport on its batch once it has applied. The download joins that with the
// database's per-client counts (import_batch_counts) and writes CSV. Nothing here reads a value from a file: the skipped
// rows carry the file, the row and a code, and the photos carry their paths.

export type ReportPhotoFailure = { path: string; reason: string; attempts: number; clientExternalId?: string };

export type SavedReport = {
  version: 1;
  // The apply's own totals per table, created, updated and unchanged. Unchanged rows are only in these totals.
  counts: ApplyCounts;
  clients: { new: number; matched: number };
  matching: MatchCounts;
  exercisesCreated: CreatedExercise[];
  // Rows with an error, which the apply skipped. The client is named when the row has one.
  skipped: { file: string; row: number; code: string; message: string; clientExternalId?: string }[];
  photos: { uploaded: number; failed: ReportPhotoFailure[] };
};

// What the database returns for one batch: rows logged per client, table and action.
export type DbCount = {
  client_external_id: string | null;
  client_name: string | null;
  data_table: string;
  logged_action: string;
  row_count: number | string;
};

export function savedReport(input: {
  plan: ImportPlan;
  counts: ApplyCounts;
  exercisesCreated: CreatedExercise[];
  photos: { uploaded: number; failed: ReportPhotoFailure[] };
}): SavedReport {
  const summary = summarizePlan(input.plan);
  return {
    version: 1,
    counts: input.counts,
    clients: summary.clients,
    matching: summary.matching,
    exercisesCreated: input.exercisesCreated,
    skipped: input.plan.issues
      .filter((item) => item.severity === 'error' && item.row !== null)
      .map((item) => ({
        file: item.file,
        row: item.row ?? 0,
        code: item.code,
        message: item.message,
        ...(item.clientExternalId === undefined ? {} : { clientExternalId: item.clientExternalId }),
      })),
    photos: input.photos,
  };
}

// The table a file's rows land in. Files without a single table keep their own name in the summary.
const FILE_TABLE: Record<string, string> = {
  'clients.csv': 'clients',
  'body_metrics.csv': 'body_metrics',
  'check_ins.csv': 'imported_submissions',
  'check_in_answers.csv': 'imported_submission_answers',
  'intake_answers.csv': 'imported_submission_answers',
  'check_in_media.csv': 'check_in_media',
  'exercises.csv': 'exercises',
  'supplements.csv': 'supplements',
  'nutrition_logs.csv': 'nutrition_logs',
  'workout_logs.csv': 'workout_logs',
  'supplement_assignments.csv': 'supplement_assignments',
  'habit_answers.csv': 'imported_habit_answers',
  'coach_notes.csv': 'client_coach_notes',
};

// The data types in the order the report lists them, with the names a coach reads.
export const TABLE_LABELS: Record<string, string> = {
  clients: 'Clients',
  body_metrics: 'Weight and measurements',
  imported_submissions: 'Check-ins and intakes',
  imported_submission_answers: 'Check-in and intake answers',
  check_in_media: 'Photos',
  nutrition_targets: 'Nutrition targets',
  programs: 'Programs',
  program_weeks: 'Program weeks',
  program_days: 'Program days',
  program_day_exercises: 'Program exercises',
  meal_plans: 'Meal plans',
  meal_plan_meals: 'Meal plan meals',
  meal_plan_items: 'Meal plan items',
  nutrition_logs: 'Nutrition logs',
  workout_logs: 'Workout logs',
  supplement_assignments: 'Supplement assignments',
  imported_habit_answers: 'Habit answers',
  client_coach_notes: 'Coach notes',
  supplements: 'Supplements (library)',
  exercises: 'Exercises (library)',
};

const TABLE_ORDER = Object.keys(TABLE_LABELS);

export type SummaryRow = {
  clientExternalId: string;
  clientName: string;
  table: string;
  created: number;
  updated: number;
  skipped: number;
  failed: number;
};

// One row per client and data type. A row with no client is the library, or a skipped row with no client.
export function summaryRows(counts: DbCount[], saved: SavedReport): SummaryRow[] {
  const rows = new Map<string, SummaryRow>();
  const rowFor = (clientExternalId: string, table: string): SummaryRow => {
    const key = `${clientExternalId}\u0000${table}`;
    const existing = rows.get(key);
    if (existing) return existing;
    const created: SummaryRow = { clientExternalId, clientName: '', table, created: 0, updated: 0, skipped: 0, failed: 0 };
    rows.set(key, created);
    return created;
  };

  // A client's name comes from the database, so every row of that client carries it, including the skipped ones.
  const names = new Map<string, string>();
  for (const count of counts) {
    const row = rowFor(count.client_external_id ?? '', count.data_table);
    if (count.client_name) names.set(row.clientExternalId, count.client_name);
    const total = Number(count.row_count);
    if (count.logged_action === 'created') row.created += total;
    if (count.logged_action === 'updated') row.updated += total;
  }
  for (const skip of saved.skipped) {
    rowFor(skip.clientExternalId ?? '', FILE_TABLE[skip.file] ?? skip.file).skipped += 1;
  }
  for (const failed of saved.photos.failed) {
    rowFor(failed.clientExternalId ?? '', 'check_in_media').failed += 1;
  }
  for (const row of rows.values()) {
    row.clientName = names.get(row.clientExternalId) ?? '';
  }

  const position = (table: string) => {
    const index = TABLE_ORDER.indexOf(table);
    return index === -1 ? TABLE_ORDER.length : index;
  };
  return [...rows.values()].sort(
    (a, b) =>
      (a.clientExternalId === '' ? 1 : 0) - (b.clientExternalId === '' ? 1 : 0) ||
      a.clientExternalId.localeCompare(b.clientExternalId) ||
      position(a.table) - position(b.table) ||
      a.table.localeCompare(b.table),
  );
}

export type ProblemRow = {
  kind: 'skipped' | 'photo_failed';
  file: string;
  row: string;
  clientExternalId: string;
  code: string;
  message: string;
};

// Each skipped row and each photo that failed, one line each.
export function problemRows(saved: SavedReport): ProblemRow[] {
  return [
    ...saved.skipped.map((item) => ({
      kind: 'skipped' as const,
      file: item.file,
      row: String(item.row),
      clientExternalId: item.clientExternalId ?? '',
      code: item.code,
      message: item.message,
    })),
    ...saved.photos.failed.map((item) => ({
      kind: 'photo_failed' as const,
      file: item.path,
      row: '',
      clientExternalId: item.clientExternalId ?? '',
      code: item.reason,
      message: '',
    })),
  ];
}

// A spreadsheet reads a cell that starts with = + - or @ as a formula. Such cells get a leading apostrophe.
const FORMULA_START = /^[=+\-@\t\r]/;

export function csvCell(value: string | number): string {
  let text = String(value);
  if (FORMULA_START.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function csvText(headers: string[], rows: (string | number)[][]): string {
  return [headers, ...rows].map((cells) => cells.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export const SUMMARY_HEADERS = ['client_external_id', 'client_name', 'data', 'created', 'updated', 'skipped', 'failed'];
export const PROBLEM_HEADERS = ['kind', 'file', 'row', 'client_external_id', 'code', 'message'];

export function summaryCsv(rows: SummaryRow[]): string {
  return csvText(
    SUMMARY_HEADERS,
    rows.map((row) => [
      row.clientExternalId,
      row.clientName,
      TABLE_LABELS[row.table] ?? row.table,
      row.created,
      row.updated,
      row.skipped,
      row.failed,
    ]),
  );
}

export function problemsCsv(rows: ProblemRow[]): string {
  return csvText(
    PROBLEM_HEADERS,
    rows.map((row) => [row.kind, row.file, row.row, row.clientExternalId, row.code, row.message]),
  );
}
