import { readCsv, type CsvSpec, type CsvTable } from './csv';
import { matchKey, tidyName } from './matching';
import { MAX_ZIP_BYTES, readZip, ZipReadError, type ZipContents } from './zip';
import {
  birthDateCheck,
  clean,
  isMetric,
  MAX_PHOTO_BYTES,
  optionalText,
  type Parsed,
  parseDate,
  parseEmail,
  parseGrams,
  parseMeasurement,
  parseCheckinDay,
  parseCheckinEvery,
  parseExerciseGroup,
  parsePhase,
  parseOptionalDate,
  parseOptionalNumber,
  parseSex,
  parseTimeZone,
  parseUnitPref,
  parseUtcTimestamp,
  parseWholeNumber,
  PHOTO_TYPES,
  requiredText,
  sniffPhoto,
} from './values';
import type {
  PhotoItem,
  ApplyCheckIn,
  ApplyClient,
  ApplyCoachNote,
  ApplyExercise,
  ApplyHabitAnswer,
  ApplyIntake,
  ApplyMeal,
  ApplyMealItem,
  ApplyMealPlan,
  ApplySupplementAssignment,
  ApplyNutritionTarget,
  ApplySupplement,
  ApplyPayload,
  ApplyProgram,
  DataType,
  ExistingClient,
  FileProblem,
  ImportIssue,
  ImportPlan,
  ImportReader,
  MatchCounts,
  Severity,
  TypeCount,
  UnsupportedItem,
} from './types';

// Builds the import plan. It reads the zip and checks every row, then returns counts, issues and the rows that may be
// written. It changes nothing. The apply step writes only the payload this returns.
//
// A row is ready only if no error was recorded while it was checked. Rows that depend on a row that failed (a
// check-in for a client that failed) are errors too, so nothing is written for a missing parent.
//
// Decisions in force:
//   Under 18: refused, unless the external_id is on the batch's override list (empty by default).
//   Meal plans (from nutrition_plans.json), nutrition logs and workout logs: read-only history.
//   Supplement library rows and supplement assignments: imported. Habit assignments: not supported, listed in the dry run.
//   Habit answers: imported as read-only history, one per client, day and question.
// Still open (STUB):
//   Photos are checked here. The upload step (lib/import/run.ts) stores them and writes their rows.

export const REQUIRED_FILES = [
  'clients.csv',
  'body_metrics.csv',
  'check_ins.csv',
  'check_in_answers.csv',
  'check_in_media.csv',
  'intake_answers.csv',
  'exercises.csv',
  'supplements.csv',
  'programs.json',
  'nutrition_plans.json',
  'forms.json',
] as const;

// Listed when present, never written. Assignments stay here by decision; meal plans come from nutrition_plans.json.
const NOT_YET_SUPPORTED: Record<string, string> = {
  'meal_plans.json': 'This file is not part of the format. Meal plans come from nutrition_plans.json.',
  'habit_assignments.csv': 'Habit assignments are not imported yet.',
};

// Optional files. Read when present.
// The kit's file names, accepted as aliases of the format's names (the format's names stay).
const FILE_ALIASES: Record<string, string> = {
  'client_supplements.csv': 'supplement_assignments.csv',
  'daily_answers.csv': 'habit_answers.csv',
};

const OPTIONAL_FILES = [
  'nutrition_logs.csv',
  'workout_logs.csv',
  'supplement_assignments.csv',
  'habit_answers.csv',
  'coach_notes.csv',
] as const;

const CSV_SPECS: Record<string, CsvSpec> = {
  'clients.csv': {
    required: ['external_id', 'name'],
    known: [
      'external_id', 'name', 'email', 'phone', 'birth_date', 'sex', 'start_date', 'goal', 'package', 'unit_pref', 'timezone',
      'phase', 'checkin_day', 'checkin_every_weeks',
    ],
  },
  'body_metrics.csv': {
    required: ['external_id', 'client_external_id', 'metric', 'measured_on', 'value', 'unit'],
    known: ['external_id', 'client_external_id', 'metric', 'measured_on', 'value', 'unit'],
  },
  'check_ins.csv': {
    required: ['external_id', 'client_external_id', 'form_title', 'submitted_on'],
    known: ['external_id', 'client_external_id', 'form_external_id', 'form_title', 'submitted_on', 'submitted_at'],
  },
  'check_in_answers.csv': {
    required: ['external_id', 'check_in_external_id', 'position', 'question_text'],
    known: ['external_id', 'check_in_external_id', 'position', 'question_text', 'answer_text', 'answer_number'],
  },
  'check_in_media.csv': {
    required: ['external_id', 'check_in_external_id', 'kind', 'path', 'mime_type'],
    known: ['external_id', 'check_in_external_id', 'kind', 'path', 'mime_type'],
  },
  'intake_answers.csv': {
    required: ['external_id', 'submission_external_id', 'client_external_id', 'form_title', 'submitted_on', 'position', 'question_text'],
    known: [
      'external_id', 'submission_external_id', 'client_external_id', 'form_title', 'submitted_on', 'position',
      'question_text', 'answer_text', 'answer_number',
    ],
  },
  'exercises.csv': {
    required: ['external_id', 'name', 'muscle_group'],
    known: ['external_id', 'name', 'muscle_group', 'equipment', 'cue'],
  },
  'supplements.csv': {
    required: ['external_id', 'name'],
    known: ['external_id', 'name', 'default_dose', 'notes'],
  },
  'nutrition_logs.csv': {
    required: ['external_id', 'client_external_id', 'log_date', 'food_name', 'grams'],
    known: ['external_id', 'client_external_id', 'log_date', 'meal_name', 'food_name', 'grams'],
  },
  'workout_logs.csv': {
    required: ['external_id', 'client_external_id', 'performed_on', 'exercise_name', 'set_number'],
    known: ['external_id', 'client_external_id', 'performed_on', 'exercise_name', 'set_number', 'reps_done', 'weight', 'weight_unit'],
  },
  'supplement_assignments.csv': {
    required: ['external_id', 'client_external_id', 'dose', 'starts_on'],
    known: [
      'external_id', 'client_external_id', 'supplement_external_id', 'supplement_name', 'dose', 'timing', 'starts_on', 'ends_on',
    ],
  },
  'habit_answers.csv': {
    required: ['external_id', 'client_external_id', 'log_date', 'question'],
    known: ['external_id', 'client_external_id', 'log_date', 'question', 'answer'],
  },
  'coach_notes.csv': {
    required: ['external_id', 'client_external_id', 'body', 'log_date'],
    known: ['external_id', 'client_external_id', 'body', 'log_date'],
  },
};

const FILE_TYPE: Record<string, DataType> = {
  'clients.csv': 'clients',
  'body_metrics.csv': 'body_metrics',
  'check_ins.csv': 'check_ins',
  'check_in_answers.csv': 'check_in_answers',
  'check_in_media.csv': 'check_in_media',
  'intake_answers.csv': 'intake_answers',
  'exercises.csv': 'exercises',
  'programs.json': 'programs',
  'nutrition_plans.json': 'nutrition_targets',
  'supplements.csv': 'supplements',
  'nutrition_logs.csv': 'nutrition_logs',
  'workout_logs.csv': 'workout_logs',
  'supplement_assignments.csv': 'supplement_assignments',
  'habit_answers.csv': 'habit_answers',
  'coach_notes.csv': 'coach_notes',
};

const CODE_TEXT: Record<string, string> = {
  required: 'is required.',
  too_long: 'is too long.',
  bad_date: 'must be a date like 2026-09-07.',
  bad_timestamp: 'must be UTC, like 2026-09-07T18:30:00Z.',
  bad_number: 'must be a whole number or a number.',
  out_of_range: 'is outside the allowed range.',
  bad_unit: 'is not a unit for this metric.',
  bad_value: 'is not one of the allowed values.',
  bad_email: 'is not a valid email address.',
  bad_timezone: 'is not a known time zone name.',
  bad_unit_pref: 'must be kg or lb.',
};

export type PlanInput = {
  zip: Uint8Array;
  source: string;
  today: string;
  reader: ImportReader;
  // The per-batch under-18 override: these external_ids are imported even when the client is under 18.
  allowUnder18ExternalIds?: readonly string[];
};

type Ctx = {
  today: string;
  issues: ImportIssue[];
  fileProblems: FileProblem[];
  contents: ZipContents;
  // The client each CSV row belongs to, by file and row number. Filled as each table is read.
  clientOf: Map<string, string>;
};

const rowKey = (file: string, row: number): string => `${file}\u0000${row}`;

function issue(ctx: Ctx, file: string, row: number | null, severity: Severity, code: string, message: string, externalId?: string): void {
  const clientExternalId = row === null ? undefined : ctx.clientOf.get(rowKey(file, row));
  ctx.issues.push({
    file,
    row,
    severity,
    code,
    message,
    ...(externalId === undefined ? {} : { externalId }),
    ...(clientExternalId === undefined ? {} : { clientExternalId }),
  });
}

// True if an error was recorded after position `start` in the issue list.
function failedSince(ctx: Ctx, start: number): boolean {
  return ctx.issues.slice(start).some((item) => item.severity === 'error');
}

// Unwraps a check. On failure, records the issue (column name and rule, never the value) and returns undefined.
function take<T>(ctx: Ctx, file: string, row: number, column: string, check: Parsed<T>): T | undefined {
  if (check.ok) return check.value;
  issue(ctx, file, row, 'error', check.code, `${column}: ${CODE_TEXT[check.code] ?? 'is not valid.'}`);
  return undefined;
}

function emptyMatchCounts(): MatchCounts {
  return {
    exercises: { rows: 0, matched: 0, created: 0 },
    foods: { rows: 0, matched: 0, matchedByAlias: 0, keptAsText: 0, created: 0 },
    placeholders: 0,
  };
}

function emptyCounts(): Record<DataType, TypeCount> {
  const zero = (): TypeCount => ({ rows: 0, ready: 0, errors: 0, warnings: 0 });
  return {
    clients: zero(),
    body_metrics: zero(),
    check_ins: zero(),
    check_in_answers: zero(),
    check_in_media: zero(),
    intake_answers: zero(),
    exercises: zero(),
    programs: zero(),
    nutrition_targets: zero(),
    meal_plans: zero(),
    nutrition_logs: zero(),
    workout_logs: zero(),
    supplements: zero(),
    supplement_assignments: zero(),
    habit_answers: zero(),
    coach_notes: zero(),
  };
}

function emptyPayload(): ApplyPayload {
  return {
    meal_plans: [],
    nutrition_logs: [],
    workout_logs: [],
    supplements: [],
    clients: [],
    body_metrics: [],
    check_ins: [],
    check_in_answers: [],
    intakes: [],
    intake_answers: [],
    exercises: [],
    programs: [],
    nutrition_targets: [],
    supplement_assignments: [],
    habit_answers: [],
    coach_notes: [],
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseTable(ctx: Ctx, file: string): CsvTable | null {
  const bytes = ctx.contents.files.get(file);
  if (!bytes) return null;
  const result = readCsv(bytes, file, CSV_SPECS[file]);
  if (!result.ok) {
    ctx.fileProblems.push({ file, code: result.code, message: result.message });
    return null;
  }
  if (result.table.unknownColumns.length > 0) {
    issue(ctx, file, null, 'warning', 'unknown_columns', `Ignored columns: ${result.table.unknownColumns.join(', ')}.`);
  }
  for (const row of result.table.badWidthRows) {
    issue(ctx, file, row, 'error', 'wrong_cell_count', 'This row has a different number of cells from the header.');
  }
  // Each row's client, so a later issue on that row can name it. clients.csv rows are their own client.
  for (const record of result.table.records) {
    const client = file === 'clients.csv' ? record.values.external_id : record.values.client_external_id;
    if (client) ctx.clientOf.set(rowKey(file, record.row), client);
  }
  return result.table;
}

function readJsonFile(ctx: Ctx, file: string): unknown | null {
  const bytes = ctx.contents.files.get(file);
  if (!bytes) return null;
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    ctx.fileProblems.push({ file, code: 'not_utf8', message: `${file} is not UTF-8.` });
    return null;
  }
  try {
    return JSON.parse(text.startsWith('﻿') ? text.slice(1) : text) as unknown;
  } catch {
    ctx.fileProblems.push({ file, code: 'bad_json', message: `${file} is not valid JSON.` });
    return null;
  }
}

export async function buildImportPlan(input: PlanInput): Promise<ImportPlan> {
  const issues: ImportIssue[] = [];
  const fileProblems: FileProblem[] = [];
  const counts = emptyCounts();
  const payload = emptyPayload();
  const unsupported: UnsupportedItem[] = [];
  const clientsCount = { new: 0, matched: 0 };
  const photos = { found: 0, ready: 0, pendingUpload: 0, skippedVideo: 0 };
  const photoItems: PhotoItem[] = [];
  const exercisesToCreate: string[] = [];
  const matching: MatchCounts = emptyMatchCounts();
  // The placeholders (exercises created as Full body for a program or a workout), by match key, counted once each.
  const placeholderNames = new Set<string>();
  // The food library by match key, before the account's aliases are added (see the finish step).
  let exactFoodIds = new Map<string, string>();
  const source = clean(input.source);
  const allow = new Set((input.allowUnder18ExternalIds ?? []).map((value) => clean(value)));

  const finish = (): ImportPlan => {
    const errorRows = new Map<string, Set<number | null>>();
    for (const item of issues) {
      const type = FILE_TYPE[item.file];
      if (!type) continue;
      if (item.severity === 'warning') counts[type].warnings += 1;
      if (item.severity === 'error') {
        const set = errorRows.get(item.file) ?? new Set<number | null>();
        set.add(item.row);
        errorRows.set(item.file, set);
      }
    }
    for (const [file, rows] of errorRows) {
      const type = FILE_TYPE[file];
      if (type) counts[type].errors += rows.size;
    }
    // Foods: every meal item and nutrition log row that passed. A row with no food id is kept as text.
    const foodRows: { food_name: string; food_id: string | null }[] = [
      ...payload.meal_plans.flatMap((plan) => plan.meals.flatMap((meal) => meal.items)),
      ...payload.nutrition_logs,
    ];
    // A row matched by alias: its food id is not the one its exact name gives.
    const byAlias = (row: { food_name: string; food_id: string | null }) =>
      row.food_id !== null && exactFoodIds.get(matchKey(row.food_name)) !== row.food_id;
    matching.foods = {
      rows: foodRows.length,
      matched: foodRows.filter((row) => row.food_id !== null && !byAlias(row)).length,
      matchedByAlias: foodRows.filter(byAlias).length,
      keptAsText: foodRows.filter((row) => row.food_id === null).length,
      created: 0,
    };
    matching.placeholders = placeholderNames.size;
    return {
      canApply: fileProblems.length === 0,
      fileProblems,
      matching,
      counts,
      clients: clientsCount,
      photos,
      photoItems,
      exercisesToCreate,
      unsupported,
      issues,
      payload,
    };
  };

  if (source.length < 1 || source.length > 40) {
    fileProblems.push({ file: 'import', code: 'bad_source', message: 'The import needs a name of 1 to 40 characters.' });
  }
  if (input.zip.byteLength > MAX_ZIP_BYTES) {
    fileProblems.push({ file: 'import.zip', code: 'zip_too_large', message: 'The zip is too large.' });
  }
  if (fileProblems.length > 0) return finish();

  let contents: ZipContents;
  try {
    contents = readZip(input.zip);
  } catch (error) {
    const code = error instanceof ZipReadError ? error.code : 'not_a_zip';
    fileProblems.push({ file: 'import.zip', code, message: 'The file is not a readable zip.' });
    return finish();
  }
  // The names the kit uses, read as the format's own names. Both names in one zip is a file problem: keep one.
  for (const [alias, canonical] of Object.entries(FILE_ALIASES)) {
    const bytes = contents.files.get(alias);
    if (!bytes) continue;
    if (contents.files.has(canonical)) {
      fileProblems.push({ file: alias, code: 'duplicate_file', message: `${alias} and ${canonical} are both in the zip. Keep one.` });
      continue;
    }
    contents.files.set(canonical, bytes);
    contents.files.delete(alias);
  }
  const ctx: Ctx = { today: input.today, issues, fileProblems, contents, clientOf: new Map() };

  for (const name of REQUIRED_FILES) {
    if (contents.unreadable.has(name)) {
      fileProblems.push({ file: name, code: 'unreadable_file', message: `${name} could not be read from the zip.` });
    } else if (!contents.files.has(name)) {
      fileProblems.push({ file: name, code: 'missing_file', message: `${name} is missing from the zip.` });
    }
  }
  for (const name of contents.files.keys()) {
    if (name.startsWith('media/') || (REQUIRED_FILES as readonly string[]).includes(name) || (OPTIONAL_FILES as readonly string[]).includes(name)) continue;
    if (name in NOT_YET_SUPPORTED) {
      unsupported.push({ file: name, reason: NOT_YET_SUPPORTED[name] });
    } else {
      issue(ctx, name, null, 'warning', 'unknown_file_ignored', 'This file is not part of the format and is ignored.');
    }
  }

  const existing: ExistingClient[] = await input.reader.clients();
  // The exercise library by match key. The value is the name as the library keeps it, which the apply step matches.
  const exerciseLibrary = new Map<string, string>();
  for (const name of await input.reader.exerciseNames()) {
    if (!exerciseLibrary.has(matchKey(name))) exerciseLibrary.set(matchKey(name), name);
  }
  const forms = await input.reader.forms();
  const foods = await input.reader.foods();
  // Exact library names first. Then this account's aliases, for a name that has no exact match.
  exactFoodIds = new Map(foods.map((food) => [matchKey(food.name), food.id] as const));
  const foodIds = new Map(exactFoodIds);
  for (const alias of await input.reader.foodAliases()) {
    if (!foodIds.has(matchKey(alias.alias))) foodIds.set(matchKey(alias.alias), alias.food_id);
  }
  const libraryRows = await input.reader.supplements();
  const supplementNameSet = new Set(libraryRows.map((row) => row.name.toLowerCase()));
  const habitAnswers = await input.reader.habitAnswers();
  const coachNotes = await input.reader.coachNotes();

  // 1. Clients.
  const clientsByExternal = new Map<string, number>();
  const invalidClients = new Set<string>();
  const clientRows = parseTable(ctx, 'clients.csv');
  if (clientRows) {
    counts.clients.rows = clientRows.records.length + clientRows.badWidthRows.length;
    const seenExternal = new Set<string>();
    const seenEmail = new Set<string>();
    for (const { row, values: v } of clientRows.records) {
      const start = issues.length;
      const externalId = take(ctx, 'clients.csv', row, 'external_id', requiredText(v.external_id, 200));
      const name = take(ctx, 'clients.csv', row, 'name', requiredText(v.name, 80));
      const email = take(ctx, 'clients.csv', row, 'email', parseEmail(v.email));
      const phone = take(ctx, 'clients.csv', row, 'phone', optionalText(v.phone, 40));
      const sex = take(ctx, 'clients.csv', row, 'sex', parseSex(v.sex));
      const startDate = take(ctx, 'clients.csv', row, 'start_date', parseOptionalDate(v.start_date));
      const goal = take(ctx, 'clients.csv', row, 'goal', optionalText(v.goal, 280));
      const pkg = take(ctx, 'clients.csv', row, 'package', optionalText(v.package, 80));
      const unit = take(ctx, 'clients.csv', row, 'unit_pref', parseUnitPref(v.unit_pref));
      const timezone = take(ctx, 'clients.csv', row, 'timezone', parseTimeZone(v.timezone));
      const phase = take(ctx, 'clients.csv', row, 'phase', parsePhase(v.phase));
      const checkinDay = take(ctx, 'clients.csv', row, 'checkin_day', parseCheckinDay(v.checkin_day));
      const checkinEvery = take(ctx, 'clients.csv', row, 'checkin_every_weeks', parseCheckinEvery(v.checkin_every_weeks));
      if (checkinDay !== undefined && checkinEvery !== undefined && (checkinDay === null) !== (checkinEvery === null)) {
        issue(ctx, 'clients.csv', row, 'error', 'checkin_pair', 'checkin_day and checkin_every_weeks go together: give both, or neither.');
      }
      let birthDate: string | null = null;
      let needsDob = false;
      if (clean(v.birth_date) === '') {
        needsDob = true;
        issue(ctx, 'clients.csv', row, 'warning', 'missing_birth_date', 'birth_date is blank, so the client is flagged DOB needed.');
      } else {
        const parsed = take(ctx, 'clients.csv', row, 'birth_date', parseDate(v.birth_date));
        if (parsed !== undefined) {
          const check = birthDateCheck(parsed, ctx.today);
          // The minimum age is 18. The only exception is an external_id on the batch's override list, which the coach sets.
          if (check === 'under_minimum' && allow.has(clean(v.external_id))) {
            issue(ctx, 'clients.csv', row, 'warning', 'under_18_override', 'birth_date: the client is under 18. Imported because this external_id is on the override list.', clean(v.external_id));
          } else if (check === 'under_minimum') {
            issue(ctx, 'clients.csv', row, 'error', 'under_minimum', 'birth_date: the client is under 18. Not imported. Only an external_id on the override list is imported.', clean(v.external_id));
          } else if (check !== 'ok') {
            issue(ctx, 'clients.csv', row, 'error', 'bad_birth_date', 'birth_date: must be a past date.');
          }
          birthDate = parsed;
        }
      }
      if (
        failedSince(ctx, start) ||
        externalId === undefined || name === undefined || email === undefined || phone === undefined ||
        sex === undefined || startDate === undefined || goal === undefined || pkg === undefined ||
        unit === undefined || timezone === undefined || phase === undefined || checkinDay === undefined || checkinEvery === undefined
      ) {
        if (externalId) invalidClients.add(externalId);
        continue;
      }
      if (seenExternal.has(externalId)) {
        issue(ctx, 'clients.csv', row, 'error', 'duplicate_external_id', 'external_id is already used by another row in this file.');
        invalidClients.add(externalId);
        continue;
      }
      const emailKey = email ? email.toLowerCase() : null;
      if (emailKey !== null && seenEmail.has(emailKey)) {
        issue(ctx, 'clients.csv', row, 'error', 'duplicate_email', 'email is already used by another row in this file.');
        invalidClients.add(externalId);
        continue;
      }
      // Matched only by source + external id. An email that belongs to another client is a conflict: the row is
      // reported and nothing is written for it, and no existing client is moved.
      const sameSource = existing.find((c) => c.import_source === source && c.external_id === externalId);
      const emailConflict =
        emailKey !== null &&
        existing.some((c) => c.email !== null && c.email.toLowerCase() === emailKey && !(c.import_source === source && c.external_id === externalId));
      if (emailConflict) {
        issue(ctx, 'clients.csv', row, 'error', 'email_conflict', 'email belongs to another client in this account. This row is not imported.', externalId);
        invalidClients.add(externalId);
        continue;
      }
      seenExternal.add(externalId);
      if (emailKey !== null) seenEmail.add(emailKey);
      if (sameSource) clientsCount.matched += 1;
      else clientsCount.new += 1;
      const client: ApplyClient = {
        row,
        external_id: externalId,
        name,
        email,
        phone,
        birth_date: birthDate,
        sex,
        start_date: startDate,
        goal,
        package: pkg,
        unit_pref: unit,
        timezone,
        needs_dob: needsDob,
        phase,
        checkin_day: checkinDay,
        checkin_every_weeks: checkinEvery,
      };
      payload.clients.push(client);
      clientsByExternal.set(externalId, row);
    }
    counts.clients.ready = payload.clients.length;
  }

  // Reference check for every file that names a client. A client that failed in clients.csv is named as skipped.
  const clientRef = (file: string, row: number, value: string): boolean => {
    if (value === '') {
      issue(ctx, file, row, 'error', 'required', 'client_external_id: is required.');
      return false;
    }
    if (clientsByExternal.has(value)) return true;
    if (invalidClients.has(value)) {
      issue(ctx, file, row, 'error', 'client_row_skipped', 'client_external_id: that client is not imported, so this row is skipped.');
    } else {
      issue(ctx, file, row, 'error', 'unknown_client', 'client_external_id: does not match a row in clients.csv.');
    }
    return false;
  };

  // 2. Body metrics.
  const metricRows = parseTable(ctx, 'body_metrics.csv');
  if (metricRows) {
    counts.body_metrics.rows = metricRows.records.length + metricRows.badWidthRows.length;
    const seen = new Set<string>();
    for (const { row, values: v } of metricRows.records) {
      const start = issues.length;
      const externalId = take(ctx, 'body_metrics.csv', row, 'external_id', requiredText(v.external_id, 200));
      const client = clean(v.client_external_id);
      const clientOk = clientRef('body_metrics.csv', row, client);
      const metricText = clean(v.metric);
      const metric = isMetric(metricText) ? metricText : null;
      if (metric === null) issue(ctx, 'body_metrics.csv', row, 'error', 'bad_value', 'metric: must be weight, body_fat, waist, hips, chest, arm or thigh.');
      const day = take(ctx, 'body_metrics.csv', row, 'measured_on', parseDate(v.measured_on));
      if (day !== undefined && day > ctx.today) issue(ctx, 'body_metrics.csv', row, 'error', 'future_date', 'measured_on: is in the future.');
      const measurement = metric !== null ? take(ctx, 'body_metrics.csv', row, 'value', parseMeasurement(metric, v.value, v.unit)) : undefined;
      if (failedSince(ctx, start) || externalId === undefined || !clientOk || metric === null || day === undefined || measurement === undefined) continue;
      if (day > ctx.today) continue;
      const key = `${client}|${metric}|${day}`;
      if (seen.has(key)) {
        issue(ctx, 'body_metrics.csv', row, 'error', 'duplicate_measurement', 'a value for this client, metric and day is already in this file.');
        continue;
      }
      seen.add(key);
      payload.body_metrics.push({
        row,
        external_id: externalId,
        client_external_id: client,
        metric,
        measured_on: day,
        original_value: measurement.original,
        original_unit: measurement.unit,
        canonical_value: measurement.canonical,
      });
    }
    counts.body_metrics.ready = payload.body_metrics.length;
  }

  // Forms are read for links only. The importer creates no forms.
  const formTitles = new Map<string, string>();
  const formsJson = readJsonFile(ctx, 'forms.json');
  if (formsJson !== null) {
    const list = isObject(formsJson) && Array.isArray(formsJson.forms) ? formsJson.forms : null;
    if (!list) {
      fileProblems.push({ file: 'forms.json', code: 'bad_structure', message: 'forms.json needs a "forms" list.' });
    } else {
      for (const item of list) {
        if (isObject(item) && typeof item.external_id === 'string' && typeof item.title === 'string') {
          formTitles.set(item.external_id, item.title);
        } else {
          issue(ctx, 'forms.json', null, 'warning', 'bad_form', 'A form without an external_id or title is ignored.');
        }
      }
    }
  }

  // 3. Check-ins.
  const checkInRows = parseTable(ctx, 'check_ins.csv');
  // Each check-in's external id, with its client's external id, so a photo can name its client.
  const checkIns = new Map<string, string>();
  if (checkInRows) {
    counts.check_ins.rows = checkInRows.records.length + checkInRows.badWidthRows.length;
    const seen = new Set<string>();
    for (const { row, values: v } of checkInRows.records) {
      const start = issues.length;
      const externalId = take(ctx, 'check_ins.csv', row, 'external_id', requiredText(v.external_id, 200));
      const client = clean(v.client_external_id);
      const clientOk = clientRef('check_ins.csv', row, client);
      const title = take(ctx, 'check_ins.csv', row, 'form_title', requiredText(v.form_title, 80));
      const day = take(ctx, 'check_ins.csv', row, 'submitted_on', parseDate(v.submitted_on));
      const at = take(ctx, 'check_ins.csv', row, 'submitted_at', parseUtcTimestamp(v.submitted_at));
      if (failedSince(ctx, start) || externalId === undefined || !clientOk || title === undefined || day === undefined || at === undefined) continue;
      if (day > ctx.today) {
        issue(ctx, 'check_ins.csv', row, 'error', 'future_date', 'submitted_on: is in the future.');
        continue;
      }
      if (seen.has(externalId)) {
        issue(ctx, 'check_ins.csv', row, 'error', 'duplicate_external_id', 'external_id is already used by another row in this file.');
        continue;
      }
      seen.add(externalId);
      checkIns.set(externalId, client);
      const formCode = clean(v.form_external_id);
      let formId: string | null = null;
      if (formCode !== '') {
        const formTitle = formTitles.get(formCode);
        if (formTitle === undefined) {
          issue(ctx, 'check_ins.csv', row, 'warning', 'unknown_form', 'form_external_id: is not in forms.json, so the check-in has no form link.');
        } else {
          formId = forms.find((f) => f.type === 'check_in' && f.title.toLowerCase() === formTitle.toLowerCase())?.id ?? null;
        }
      }
      const checkIn: ApplyCheckIn = {
        row,
        external_id: externalId,
        client_external_id: client,
        form_id: formId,
        form_title: title,
        submitted_on: day,
        submitted_at: at,
      };
      payload.check_ins.push(checkIn);
    }
    counts.check_ins.ready = payload.check_ins.length;
  }

  // 4. Check-in answers.
  const answerRows = parseTable(ctx, 'check_in_answers.csv');
  if (answerRows) {
    counts.check_in_answers.rows = answerRows.records.length + answerRows.badWidthRows.length;
    const seen = new Set<string>();
    for (const { row, values: v } of answerRows.records) {
      const start = issues.length;
      const externalId = take(ctx, 'check_in_answers.csv', row, 'external_id', requiredText(v.external_id, 200));
      const checkIn = clean(v.check_in_external_id);
      if (checkIn === '' || !checkIns.has(checkIn)) {
        issue(ctx, 'check_in_answers.csv', row, 'error', checkIn === '' ? 'required' : 'unknown_check_in', 'check_in_external_id: must match a check-in in check_ins.csv.');
        continue;
      }
      const position = take(ctx, 'check_in_answers.csv', row, 'position', parseWholeNumber(v.position, 0, 10000));
      const question = take(ctx, 'check_in_answers.csv', row, 'question_text', requiredText(v.question_text, 500));
      const answer = take(ctx, 'check_in_answers.csv', row, 'answer_text', optionalText(v.answer_text, 5000));
      const number = take(ctx, 'check_in_answers.csv', row, 'answer_number', parseOptionalNumber(v.answer_number));
      if (failedSince(ctx, start) || externalId === undefined || position === undefined || question === undefined || answer === undefined || number === undefined) continue;
      const key = `${checkIn}|${position}`;
      if (seen.has(key)) {
        issue(ctx, 'check_in_answers.csv', row, 'error', 'duplicate_position', 'position is already used for this check-in.');
        continue;
      }
      seen.add(key);
      payload.check_in_answers.push({
        row,
        external_id: externalId,
        check_in_external_id: checkIn,
        position,
        question_text: question,
        answer_text: answer,
        answer_number: number,
      });
    }
    counts.check_in_answers.ready = payload.check_in_answers.length;
  }

  // 5. Check-in media: photos only. The file is in media/, readable, a known type, and at most 15 MB.
  const mediaRows = parseTable(ctx, 'check_in_media.csv');
  if (mediaRows) {
    counts.check_in_media.rows = mediaRows.records.length + mediaRows.badWidthRows.length;
    for (const { row, values: v } of mediaRows.records) {
      const kind = clean(v.kind);
      if (kind === 'photo') photos.found += 1;
      const checkIn = clean(v.check_in_external_id);
      if (checkIn === '' || !checkIns.has(checkIn)) {
        issue(ctx, 'check_in_media.csv', row, 'error', 'unknown_check_in', 'check_in_external_id: must match a check-in in check_ins.csv.');
        continue;
      }
      if (kind === 'video') {
        issue(ctx, 'check_in_media.csv', row, 'warning', 'video_not_supported', 'Videos are not supported yet. This row is skipped.');
        photos.skippedVideo += 1;
        continue;
      }
      if (kind !== 'photo') {
        issue(ctx, 'check_in_media.csv', row, 'error', 'bad_value', 'kind: must be photo or video.');
        continue;
      }
      const relative = clean(v.path);
      if (relative === '' || relative.startsWith('/') || relative.includes('..') || relative.includes('\\') || relative.length > 300) {
        issue(ctx, 'check_in_media.csv', row, 'error', 'unsafe_path', 'path: must be relative to media/, with no leading slash and no "..".');
        continue;
      }
      const entry = `media/${relative}`;
      if (contents.unreadable.has(entry)) {
        issue(ctx, 'check_in_media.csv', row, 'error', 'unreadable_photo', 'The photo could not be read from the zip.');
        continue;
      }
      const bytes = contents.files.get(entry);
      if (!bytes) {
        issue(ctx, 'check_in_media.csv', row, 'error', 'missing_photo', 'The photo named in path is not in media/.');
        continue;
      }
      const sniffed = sniffPhoto(bytes);
      if (sniffed === null) {
        issue(ctx, 'check_in_media.csv', row, 'error', 'unreadable_photo', 'The file is not a jpeg, png or webp image.');
        continue;
      }
      if (bytes.length > MAX_PHOTO_BYTES) {
        issue(ctx, 'check_in_media.csv', row, 'error', 'photo_too_large', 'The photo is larger than 15 MB.');
        continue;
      }
      const mime = clean(v.mime_type);
      if (!(PHOTO_TYPES as readonly string[]).includes(mime)) {
        issue(ctx, 'check_in_media.csv', row, 'error', 'bad_value', 'mime_type: must be image/jpeg, image/png or image/webp.');
        continue;
      }
      if (mime !== sniffed) {
        issue(ctx, 'check_in_media.csv', row, 'error', 'mime_mismatch', 'mime_type: does not match the file.');
        continue;
      }
      photos.ready += 1;
      photos.pendingUpload += 1;
      photoItems.push({
        row,
        externalId: clean(v.external_id),
        checkInExternalId: checkIn,
        clientExternalId: checkIns.get(checkIn) ?? '',
        entry,
        relativePath: relative,
        mime,
        size: bytes.length,
      });
    }
    counts.check_in_media.ready = photos.ready;
  }

  // 6. Intake answers. Each row names its intake. The intake's header (client, title, date) comes from its first row.
  const intakeRows = parseTable(ctx, 'intake_answers.csv');
  if (intakeRows) {
    counts.intake_answers.rows = intakeRows.records.length + intakeRows.badWidthRows.length;
    const headers = new Map<string, { client: string; title: string; day: string }>();
    const seen = new Set<string>();
    const intakes: ApplyIntake[] = [];
    for (const { row, values: v } of intakeRows.records) {
      const start = issues.length;
      const externalId = take(ctx, 'intake_answers.csv', row, 'external_id', requiredText(v.external_id, 200));
      const submission = take(ctx, 'intake_answers.csv', row, 'submission_external_id', requiredText(v.submission_external_id, 200));
      const client = clean(v.client_external_id);
      const clientOk = clientRef('intake_answers.csv', row, client);
      const title = take(ctx, 'intake_answers.csv', row, 'form_title', requiredText(v.form_title, 80));
      const day = take(ctx, 'intake_answers.csv', row, 'submitted_on', parseDate(v.submitted_on));
      const position = take(ctx, 'intake_answers.csv', row, 'position', parseWholeNumber(v.position, 0, 10000));
      const question = take(ctx, 'intake_answers.csv', row, 'question_text', requiredText(v.question_text, 500));
      const answer = take(ctx, 'intake_answers.csv', row, 'answer_text', optionalText(v.answer_text, 5000));
      const number = take(ctx, 'intake_answers.csv', row, 'answer_number', parseOptionalNumber(v.answer_number));
      if (
        failedSince(ctx, start) || externalId === undefined || submission === undefined || !clientOk ||
        title === undefined || day === undefined || position === undefined || question === undefined ||
        answer === undefined || number === undefined
      ) continue;
      const first = headers.get(submission);
      if (first && (first.client !== client || first.title !== title || first.day !== day)) {
        issue(ctx, 'intake_answers.csv', row, 'error', 'intake_header_mismatch', 'client_external_id, form_title and submitted_on must match the first row of this intake.');
        continue;
      }
      const key = `${submission}|${position}`;
      if (seen.has(key)) {
        issue(ctx, 'intake_answers.csv', row, 'error', 'duplicate_position', 'position is already used in this intake.');
        continue;
      }
      seen.add(key);
      if (!first) {
        headers.set(submission, { client, title, day });
        intakes.push({ row, external_id: submission, client_external_id: client, form_title: title, submitted_on: day });
      }
      payload.intake_answers.push({
        row,
        external_id: externalId,
        submission_external_id: submission,
        position,
        question_text: question,
        answer_text: answer,
        answer_number: number,
      });
    }
    payload.intakes.push(...intakes);
    counts.intake_answers.ready = payload.intake_answers.length;
  }

  // 7. Exercises. Each name is matched to the library first, by match key (see matching.ts): a match is reused and not
  // created. A name with no match is created. A repeated name keeps its first row; the other rows are reported.
  const exerciseRows = parseTable(ctx, 'exercises.csv');
  const exerciseKnown = new Map<string, { name: string; muscle_group: string; equipment: string | null; cue: string | null }>();
  if (exerciseRows) {
    counts.exercises.rows = exerciseRows.records.length + exerciseRows.badWidthRows.length;
    for (const { row, values: v } of exerciseRows.records) {
      const start = issues.length;
      const externalId = take(ctx, 'exercises.csv', row, 'external_id', requiredText(v.external_id, 200));
      const name = take(ctx, 'exercises.csv', row, 'name', requiredText(v.name, 80));
      const group = take(ctx, 'exercises.csv', row, 'muscle_group', parseExerciseGroup(v.muscle_group));
      const equipment = take(ctx, 'exercises.csv', row, 'equipment', optionalText(v.equipment, 80));
      const cue = take(ctx, 'exercises.csv', row, 'cue', optionalText(v.cue, 1000));
      if (failedSince(ctx, start) || externalId === undefined || name === undefined || group === undefined || equipment === undefined || cue === undefined) continue;
      if (clean(v.muscle_group) === '') {
        issue(ctx, 'exercises.csv', row, 'warning', 'muscle_group_unassigned', 'muscle_group is blank: the exercise is created as Unassigned. Check it.');
      }
      const key = matchKey(name);
      if (exerciseKnown.has(key)) {
        issue(ctx, 'exercises.csv', row, 'error', 'duplicate_name', 'name is already used by another row in this file.');
        continue;
      }
      const libraryName = exerciseLibrary.get(key);
      if (libraryName !== undefined) {
        exerciseKnown.set(key, { name: libraryName, muscle_group: group, equipment, cue });
        matching.exercises.matched += 1;
      } else {
        const created = tidyName(name);
        exerciseKnown.set(key, { name: created, muscle_group: group, equipment, cue });
        payload.exercises.push({ name: created, muscle_group: group, equipment, cue });
        exercisesToCreate.push(created);
        matching.exercises.created += 1;
      }
    }
    counts.exercises.ready = exerciseKnown.size;
    matching.exercises.rows = counts.exercises.ready;
  }

  // 7b. Supplement library (the library only, not assignments). Matched by name when the batch applies.
  const supplementRows = parseTable(ctx, 'supplements.csv');
  if (supplementRows) {
    counts.supplements.rows = supplementRows.records.length + supplementRows.badWidthRows.length;
    const seen = new Set<string>();
    for (const { row, values: v } of supplementRows.records) {
      const start = issues.length;
      const externalId = take(ctx, 'supplements.csv', row, 'external_id', requiredText(v.external_id, 200));
      const name = take(ctx, 'supplements.csv', row, 'name', requiredText(v.name, 80));
      const dose = take(ctx, 'supplements.csv', row, 'default_dose', optionalText(v.default_dose, 80));
      const notes = take(ctx, 'supplements.csv', row, 'notes', optionalText(v.notes, 500));
      if (failedSince(ctx, start) || externalId === undefined || name === undefined || dose === undefined || notes === undefined) continue;
      if (seen.has(name.toLowerCase())) {
        issue(ctx, 'supplements.csv', row, 'error', 'duplicate_name', 'name is already used by another row in this file.');
        continue;
      }
      seen.add(name.toLowerCase());
      const item: ApplySupplement = { row, external_id: externalId, name, default_dose: dose, notes };
      payload.supplements.push(item);
    }
    counts.supplements.ready = payload.supplements.length;
  }

  // 7c. Supplement assignments (optional file): which library item a client takes, and from when. The supplement is named by
  // external id or by name. It is found among this file's library rows, or the account's library (by source + external id,
  // then by name). A supplement that is not found is an error: nothing is created for it.
  const assignmentRows = parseTable(ctx, 'supplement_assignments.csv');
  if (assignmentRows) {
    const file = 'supplement_assignments.csv';
    counts.supplement_assignments.rows = assignmentRows.records.length + assignmentRows.badWidthRows.length;
    const seenExternal = new Set<string>();
    const spans = new Map<string, { start: string; end: string | null }[]>();
    for (const { row, values: v } of assignmentRows.records) {
      const start = issues.length;
      const externalId = take(ctx, file, row, 'external_id', requiredText(v.external_id, 200));
      const client = clean(v.client_external_id);
      const clientOk = clientRef(file, row, client);
      const bySupplementId = clean(v.supplement_external_id);
      const byName = clean(v.supplement_name);
      if (bySupplementId === '' && byName === '') {
        issue(ctx, file, row, 'error', 'required', 'supplement_external_id or supplement_name is required.');
      }
      const dose = take(ctx, file, row, 'dose', requiredText(v.dose, 80));
      const timing = take(ctx, file, row, 'timing', optionalText(v.timing, 80));
      const startsOn = take(ctx, file, row, 'starts_on', parseDate(v.starts_on));
      const endsOn = take(ctx, file, row, 'ends_on', parseOptionalDate(v.ends_on));
      if (startsOn !== undefined && endsOn !== undefined && endsOn !== null && endsOn < startsOn) {
        issue(ctx, file, row, 'error', 'bad_dates', 'ends_on is before starts_on.');
      }
      if (
        failedSince(ctx, start) || externalId === undefined || !clientOk || dose === undefined || timing === undefined ||
        startsOn === undefined || endsOn === undefined
      ) {
        continue;
      }
      let supplementKey: string | null = null;
      if (bySupplementId !== '') {
        const fromFile = payload.supplements.find((item) => item.external_id === bySupplementId);
        const fromLibrary = libraryRows.find((item) => item.import_source === source && item.external_id === bySupplementId);
        if (fromFile) supplementKey = fromFile.name.toLowerCase();
        else if (fromLibrary) supplementKey = fromLibrary.name.toLowerCase();
      }
      if (supplementKey === null && byName !== '') {
        const key = byName.toLowerCase();
        if (payload.supplements.some((item) => item.name.toLowerCase() === key) || supplementNameSet.has(key)) supplementKey = key;
      }
      if (supplementKey === null) {
        issue(ctx, file, row, 'error', 'supplement_not_found', 'the supplement is not in the library. Add it to supplements.csv, or name one that is in the library.');
        continue;
      }
      if (seenExternal.has(externalId)) {
        issue(ctx, file, row, 'error', 'duplicate_external_id', 'external_id is already used by another row in this file.');
        continue;
      }
      // The same client and supplement may not have two assignments whose dates overlap, within this file.
      const spanKey = `${client}|${supplementKey}`;
      const earlier = spans.get(spanKey) ?? [];
      const spanEnd = endsOn ?? '9999-12-31';
      if (earlier.some((other) => startsOn <= (other.end ?? '9999-12-31') && other.start <= spanEnd)) {
        issue(ctx, file, row, 'error', 'overlap', 'this client already has this supplement for some of these dates, in this file.');
        continue;
      }
      earlier.push({ start: startsOn, end: endsOn });
      spans.set(spanKey, earlier);
      seenExternal.add(externalId);
      const item: ApplySupplementAssignment = {
        row,
        external_id: externalId,
        client_external_id: client,
        supplement_external_id: bySupplementId === '' ? null : bySupplementId,
        supplement_name: byName === '' ? null : byName,
        dose,
        timing,
        starts_on: startsOn,
        ends_on: endsOn,
      };
      payload.supplement_assignments.push(item);
    }
    counts.supplement_assignments.ready = payload.supplement_assignments.length;
  }

  // 8. Programs (read-only history). A program with any error is skipped whole. Its problems are listed with its number.
  const programsJson = readJsonFile(ctx, 'programs.json');
  if (programsJson !== null) {
    const list = isObject(programsJson) && Array.isArray(programsJson.programs) ? programsJson.programs : null;
    if (!list) {
      fileProblems.push({ file: 'programs.json', code: 'bad_structure', message: 'programs.json needs a "programs" list.' });
    } else {
      counts.programs.rows = list.length;
      const seen = new Set<string>();
      list.forEach((item, index) => {
        const number = index + 1;
        const label = `program ${number}`;
        const start = issues.length;
        const checked = checkProgram(ctx, item, number, label, clientsByExternal, invalidClients, exerciseLibrary, exerciseKnown);
        if (failedSince(ctx, start) || checked.program === null) return;
        const program = checked.program;
        if (seen.has(program.external_id)) {
          issue(ctx, 'programs.json', number, 'error', 'duplicate_external_id', `${label}: external_id is already used by another program.`);
          return;
        }
        seen.add(program.external_id);
        // Only a clean program queues the exercises it needs. A skipped program creates nothing.
        for (const pending of checked.pending) {
          payload.exercises.push(pending);
          placeholderNames.add(matchKey(pending.name));
          exercisesToCreate.push(pending.name);
          issue(ctx, 'programs.json', number, 'warning', 'exercise_placeholder', `${label}: an exercise is not in the library. It is created with the muscle group Full body. Check it.`);
        }
        payload.programs.push(program);
      });
      counts.programs.ready = payload.programs.length;
    }
  }

  // 8b. Nutrition logs and workout logs (optional files, read-only history). Foods and exercises match by name.
  const nutritionLogRows = parseTable(ctx, 'nutrition_logs.csv');
  if (nutritionLogRows) {
    counts.nutrition_logs.rows = nutritionLogRows.records.length + nutritionLogRows.badWidthRows.length;
    const seen = new Set<string>();
    for (const { row, values: v } of nutritionLogRows.records) {
      const start = issues.length;
      const externalId = take(ctx, 'nutrition_logs.csv', row, 'external_id', requiredText(v.external_id, 200));
      const client = clean(v.client_external_id);
      const clientOk = clientRef('nutrition_logs.csv', row, client);
      const logDay = take(ctx, 'nutrition_logs.csv', row, 'log_date', parseDate(v.log_date));
      const mealName = take(ctx, 'nutrition_logs.csv', row, 'meal_name', optionalText(v.meal_name, 80));
      const food = take(ctx, 'nutrition_logs.csv', row, 'food_name', requiredText(v.food_name, 500));
      const grams = take(ctx, 'nutrition_logs.csv', row, 'grams', parseGrams(v.grams));
      if (failedSince(ctx, start) || externalId === undefined || !clientOk || logDay === undefined || mealName === undefined || food === undefined || grams === undefined) continue;
      if (logDay > ctx.today) {
        issue(ctx, 'nutrition_logs.csv', row, 'error', 'future_date', 'log_date: is in the future.');
        continue;
      }
      if (seen.has(externalId)) {
        issue(ctx, 'nutrition_logs.csv', row, 'error', 'duplicate_external_id', 'external_id is already used by another row in this file.');
        continue;
      }
      seen.add(externalId);
      const foodId = foodIds.get(matchKey(food)) ?? null;
      if (foodId === null) issue(ctx, 'nutrition_logs.csv', row, 'warning', 'food_not_in_library', 'food_name: is not in the food library. It is kept as written.');
      payload.nutrition_logs.push({ row, external_id: externalId, client_external_id: client, log_date: logDay, meal_name: mealName, food_name: food, food_id: foodId, grams });
    }
    counts.nutrition_logs.ready = payload.nutrition_logs.length;
  }

  const workoutRows = parseTable(ctx, 'workout_logs.csv');
  if (workoutRows) {
    counts.workout_logs.rows = workoutRows.records.length + workoutRows.badWidthRows.length;
    const seen = new Set<string>();
    for (const { row, values: v } of workoutRows.records) {
      const start = issues.length;
      const externalId = take(ctx, 'workout_logs.csv', row, 'external_id', requiredText(v.external_id, 200));
      const client = clean(v.client_external_id);
      const clientOk = clientRef('workout_logs.csv', row, client);
      const day = take(ctx, 'workout_logs.csv', row, 'performed_on', parseDate(v.performed_on));
      const exerciseName = take(ctx, 'workout_logs.csv', row, 'exercise_name', requiredText(v.exercise_name, 80));
      const setNumber = take(ctx, 'workout_logs.csv', row, 'set_number', parseWholeNumber(v.set_number, 1, 20));
      const reps = clean(v.reps_done) === '' ? null : take(ctx, 'workout_logs.csv', row, 'reps_done', parseWholeNumber(v.reps_done, 0, 100));
      const weightValue = take(ctx, 'workout_logs.csv', row, 'weight', parseOptionalNumber(v.weight));
      const unitText = clean(v.weight_unit);
      let unit: 'kg' | 'lb' | null = null;
      if (unitText !== '') {
        if (unitText === 'kg' || unitText === 'lb') unit = unitText;
        else issue(ctx, 'workout_logs.csv', row, 'error', 'bad_unit', 'weight_unit: must be kg or lb.');
      }
      if (weightValue !== null && weightValue !== undefined && (weightValue < 0 || weightValue > 2000)) {
        issue(ctx, 'workout_logs.csv', row, 'error', 'out_of_range', 'weight: is outside the allowed range.');
      }
      if (weightValue !== null && weightValue !== undefined && unit === null) {
        issue(ctx, 'workout_logs.csv', row, 'error', 'required', 'weight_unit: is required when weight is given.');
      }
      if (failedSince(ctx, start) || externalId === undefined || !clientOk || day === undefined || exerciseName === undefined || setNumber === undefined || reps === undefined || weightValue === undefined) continue;
      if (day > ctx.today) {
        issue(ctx, 'workout_logs.csv', row, 'error', 'future_date', 'performed_on: is in the future.');
        continue;
      }
      if (seen.has(externalId)) {
        issue(ctx, 'workout_logs.csv', row, 'error', 'duplicate_external_id', 'external_id is already used by another row in this file.');
        continue;
      }
      seen.add(externalId);
      // The name the library or this import keeps for the exercise. A name with no match is created as a placeholder.
      const key = matchKey(exerciseName);
      let canonical = exerciseKnown.get(key)?.name ?? exerciseLibrary.get(key) ?? payload.exercises.find((item) => matchKey(item.name) === key)?.name;
      if (canonical === undefined) {
        canonical = tidyName(exerciseName);
        payload.exercises.push({ name: canonical, muscle_group: 'Full body', equipment: null, cue: null });
        exercisesToCreate.push(canonical);
        placeholderNames.add(key);
        issue(ctx, 'workout_logs.csv', row, 'warning', 'exercise_placeholder', 'exercise_name: is not in the library. It is created with the muscle group Full body. Check it.');
      }
      payload.workout_logs.push({
        row,
        external_id: externalId,
        client_external_id: client,
        performed_on: day,
        exercise_name: canonical,
        set_number: setNumber,
        reps_done: reps,
        weight: weightValue,
        weight_unit: weightValue === null || weightValue === undefined ? null : unit,
      });
    }
    counts.workout_logs.ready = payload.workout_logs.length;
  }

  // 8c. Habit answers (optional file, imported history). One answer per client, day and question. A duplicate in the file,
  // or an answer the account already holds for that client, day and question under another id, is an error for that row.
  const habitRows = parseTable(ctx, 'habit_answers.csv');
  if (habitRows) {
    const file = 'habit_answers.csv';
    counts.habit_answers.rows = habitRows.records.length + habitRows.badWidthRows.length;
    const seenExternal = new Set<string>();
    const seenKey = new Set<string>();
    for (const { row, values: v } of habitRows.records) {
      const start = issues.length;
      const externalId = take(ctx, file, row, 'external_id', requiredText(v.external_id, 200));
      const client = clean(v.client_external_id);
      const clientOk = clientRef(file, row, client);
      const logDay = take(ctx, file, row, 'log_date', parseDate(v.log_date));
      const question = take(ctx, file, row, 'question', requiredText(v.question, 500));
      const answer = take(ctx, file, row, 'answer', optionalText(v.answer, 2000));
      if (failedSince(ctx, start) || externalId === undefined || !clientOk || logDay === undefined || question === undefined || answer === undefined) {
        continue;
      }
      if (logDay > ctx.today) {
        issue(ctx, file, row, 'error', 'future_date', 'log_date: is in the future.');
        continue;
      }
      if (seenExternal.has(externalId)) {
        issue(ctx, file, row, 'error', 'duplicate_external_id', 'external_id is already used by another row in this file.');
        continue;
      }
      const key = `${client}|${logDay}|${question}`;
      if (seenKey.has(key)) {
        issue(ctx, file, row, 'error', 'duplicate', 'This client already has an answer to this question on this day, earlier in this file.');
        continue;
      }
      const dbClient = existing.find((c) => c.import_source === source && c.external_id === client);
      const dbDuplicate =
        dbClient !== undefined &&
        habitAnswers.some(
          (h) => h.client_id === dbClient.id && h.log_date === logDay && h.question_text === question &&
            !(h.import_source === source && h.external_id === externalId),
        );
      if (dbDuplicate) {
        issue(ctx, file, row, 'error', 'duplicate', 'This client already has an answer to this question on this day, under another id.');
        continue;
      }
      seenExternal.add(externalId);
      seenKey.add(key);
      const numeric = answer !== null && /^-?\d+(\.\d+)?$/.test(answer) && Math.abs(Number(answer)) < 100000000 ? Number(answer) : null;
      const item: ApplyHabitAnswer = {
        row,
        external_id: externalId,
        client_external_id: client,
        log_date: logDay,
        question_text: question,
        answer_text: answer,
        answer_number: numeric,
      };
      payload.habit_answers.push(item);
    }
    counts.habit_answers.ready = payload.habit_answers.length;
  }

  // 8d. Coach notes (optional file). A note the coach kept about a client, on a day. Refused: a blank body, a body over
  // 5000 characters, a day in the future, an unknown client, and a body the client already has (in this file, or in the
  // account under another id).
  const noteRows = parseTable(ctx, 'coach_notes.csv');
  if (noteRows) {
    const file = 'coach_notes.csv';
    counts.coach_notes.rows = noteRows.records.length + noteRows.badWidthRows.length;
    const seenExternal = new Set<string>();
    const seenBody = new Set<string>();
    for (const { row, values: v } of noteRows.records) {
      const start = issues.length;
      const externalId = take(ctx, file, row, 'external_id', requiredText(v.external_id, 200));
      const client = clean(v.client_external_id);
      const clientOk = clientRef(file, row, client);
      const body = take(ctx, file, row, 'body', requiredText(v.body, 5000));
      const logDay = take(ctx, file, row, 'log_date', parseDate(v.log_date));
      if (failedSince(ctx, start) || externalId === undefined || !clientOk || body === undefined || logDay === undefined) continue;
      if (logDay > ctx.today) {
        issue(ctx, file, row, 'error', 'future_date', 'log_date: is in the future.');
        continue;
      }
      if (seenExternal.has(externalId)) {
        issue(ctx, file, row, 'error', 'duplicate_external_id', 'external_id is already used by another row in this file.');
        continue;
      }
      const key = `${client}|${body}`;
      if (seenBody.has(key)) {
        issue(ctx, file, row, 'error', 'duplicate', 'This client already has a note with this text, earlier in this file.');
        continue;
      }
      const dbClient = existing.find((c) => c.import_source === source && c.external_id === client);
      const dbDuplicate =
        dbClient !== undefined &&
        coachNotes.some((n) => n.client_id === dbClient.id && n.body === body && !(n.import_source === source && n.external_id === externalId));
      if (dbDuplicate) {
        issue(ctx, file, row, 'error', 'duplicate', 'This client already has a note with this text, under another id.');
        continue;
      }
      seenExternal.add(externalId);
      seenBody.add(key);
      const item: ApplyCoachNote = { row, external_id: externalId, client_external_id: client, body, log_date: logDay };
      payload.coach_notes.push(item);
    }
    counts.coach_notes.ready = payload.coach_notes.length;
  }

  // 9. Nutrition plans: the targets are imported, from starts_on. The meals become a read-only meal plan.
  const plansJson = readJsonFile(ctx, 'nutrition_plans.json');
  if (plansJson !== null) {
    const list = isObject(plansJson) && Array.isArray(plansJson.plans) ? plansJson.plans : null;
    if (!list) {
      fileProblems.push({ file: 'nutrition_plans.json', code: 'bad_structure', message: 'nutrition_plans.json needs a "plans" list.' });
    } else {
      counts.nutrition_targets.rows = list.length;
      counts.meal_plans.rows = list.length;
      const seenExternal = new Set<string>();
      const seenClientStart = new Set<string>();
      list.forEach((item, index) => {
        const number = index + 1;
        const label = `plan ${number}`;
        if (!isObject(item)) {
          issue(ctx, 'nutrition_plans.json', number, 'error', 'bad_structure', `${label}: a plan must be an object.`);
          return;
        }
        const start = issues.length;
        const externalId = typeof item.external_id === 'string' ? item.external_id.trim() : '';
        if (externalId === '') issue(ctx, 'nutrition_plans.json', number, 'error', 'required', `${label}: external_id is required.`);
        const client = typeof item.client_external_id === 'string' ? item.client_external_id.trim() : '';
        if (!clientsByExternal.has(client)) {
          issue(ctx, 'nutrition_plans.json', number, 'error', invalidClients.has(client) ? 'client_row_skipped' : 'unknown_client', `${label}: client_external_id does not match an imported client.`);
        }
        const startsOn = parseDate(typeof item.starts_on === 'string' ? item.starts_on : '');
        if (!startsOn.ok) issue(ctx, 'nutrition_plans.json', number, 'error', 'bad_date', `${label}: starts_on: must be a date like 2026-09-01.`);
        const targets = isObject(item.targets) ? item.targets : null;
        const kcal = targets?.kcal;
        const protein = targets?.protein_g;
        const carbs = targets?.carbs_g;
        const fat = targets?.fat_g;
        const kcalOk = typeof kcal === 'number' && Number.isInteger(kcal) && kcal >= 0 && kcal <= 10000;
        const macroOk = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 9999.9;
        if (!kcalOk) issue(ctx, 'nutrition_plans.json', number, 'error', 'out_of_range', `${label}: targets.kcal must be a whole number from 0 to 10000.`);
        if (!macroOk(protein) || !macroOk(carbs) || !macroOk(fat)) {
          issue(ctx, 'nutrition_plans.json', number, 'error', 'out_of_range', `${label}: targets protein_g, carbs_g and fat_g must be numbers from 0.`);
        }
        const dayTypeValue = item.day_type;
        const dayType: 'training' | 'rest' | null | undefined =
          dayTypeValue === undefined || dayTypeValue === null ? null : dayTypeValue === 'training' || dayTypeValue === 'rest' ? dayTypeValue : undefined;
        if (dayType === undefined) issue(ctx, 'nutrition_plans.json', number, 'error', 'bad_value', `${label}: day_type must be training or rest, or empty.`);
        const planNotes = optionalText(typeof item.notes === 'string' ? item.notes : null, 1000);
        if (!planNotes.ok) issue(ctx, 'nutrition_plans.json', number, 'error', 'too_long', `${label}: notes is up to 1000 characters.`);
        const meals = parseMeals(ctx, item, number, label, foodIds);
        if (failedSince(ctx, start) || !startsOn.ok || !kcalOk) return;
        if (seenExternal.has(externalId)) {
          issue(ctx, 'nutrition_plans.json', number, 'error', 'duplicate_external_id', `${label}: external_id is already used by another plan.`);
          return;
        }
        const clientStart = `${client}|${startsOn.value}`;
        if (seenClientStart.has(clientStart)) {
          issue(ctx, 'nutrition_plans.json', number, 'error', 'duplicate_target', `${label}: this client already has a target from that date.`);
          return;
        }
        seenExternal.add(externalId);
        seenClientStart.add(clientStart);
        const target: ApplyNutritionTarget = {
          row: number,
          external_id: externalId,
          client_external_id: client,
          starts_on: startsOn.value,
          kcal: kcal as number,
          protein_g: protein as number,
          carbs_g: carbs as number,
          fat_g: fat as number,
        };
        payload.nutrition_targets.push(target);
        if (meals.length > 0) {
          const plan: ApplyMealPlan = {
            row: number,
            external_id: externalId,
            client_external_id: client,
            name: `Plan ${externalId}`.slice(0, 120),
            starts_on: startsOn.value,
            day_type: dayType ?? null,
            notes: planNotes.ok ? planNotes.value : null,
            meals,
          };
          payload.meal_plans.push(plan);
        }
      });
      counts.nutrition_targets.ready = payload.nutrition_targets.length;
      counts.meal_plans.ready = payload.meal_plans.length;
    }
  }

  return finish();
}

// The meals of a plan, checked. A problem is recorded as an error, so the whole plan is skipped. An item is grams, or a
// count in pieces or servings: a row with neither is an error. Its place in the list is its position.
function parseMeals(ctx: Ctx, item: Record<string, unknown>, number: number, label: string, foodIds: Map<string, string>): ApplyMeal[] {
  const meals: ApplyMeal[] = [];
  if (item.meals === undefined || item.meals === null) return meals;
  if (!Array.isArray(item.meals)) {
    issue(ctx, 'nutrition_plans.json', number, 'error', 'bad_structure', `${label}: meals must be a list.`);
    return meals;
  }
  const fail = (message: string) => issue(ctx, 'nutrition_plans.json', number, 'error', 'bad_structure', `${label}: ${message}`);
  const positions = new Set<number>();
  for (const meal of item.meals) {
    if (!isObject(meal)) {
      fail('each meal must be an object.');
      continue;
    }
    const position = typeof meal.position === 'number' && Number.isInteger(meal.position) && meal.position >= 0 ? meal.position : null;
    if (position === null) fail('a meal position must be a whole number of 0 or more.');
    else if (positions.has(position)) fail('a meal position is used twice.');
    if (position !== null) positions.add(position);
    const name = requiredText(typeof meal.name === 'string' ? meal.name : '', 80);
    if (!name.ok) fail('a meal name is required, up to 80 characters.');
    const mealNotes = optionalText(typeof meal.notes === 'string' ? meal.notes : null, 500);
    if (!mealNotes.ok) fail('a meal note is up to 500 characters.');
    const items: ApplyMealItem[] = [];
    for (const [itemPosition, food] of (Array.isArray(meal.items) ? meal.items : []).entries()) {
      if (!isObject(food)) {
        fail('each meal item must be an object.');
        continue;
      }
      const itemStart = ctx.issues.length;
      const foodName = requiredText(typeof food.food_name === 'string' ? food.food_name : '', 500);
      if (!foodName.ok) fail('a food_name is required, up to 500 characters.');
      const hasGrams = food.grams !== undefined && food.grams !== null;
      const grams = typeof food.grams === 'number' && food.grams > 0 && food.grams <= 5000 ? food.grams : null;
      if (hasGrams && grams === null) fail('grams must be above 0 and up to 5000.');
      const hasCount = (food.count_unit !== undefined && food.count_unit !== null) || (food.count !== undefined && food.count !== null);
      const countUnit = food.count_unit === 'piece' || food.count_unit === 'serving' ? food.count_unit : null;
      const count = typeof food.count === 'number' && food.count > 0 && food.count <= 9999.99 ? food.count : null;
      if (hasCount && (countUnit === null || count === null)) fail('count_unit (piece or serving) and count (above 0) go together.');
      if (!hasGrams && !(countUnit !== null && count !== null)) fail('an item needs grams, or count_unit and count.');
      if (failedSince(ctx, itemStart) || !foodName.ok) continue;
      const foodId = foodIds.get(matchKey(foodName.value)) ?? null;
      if (foodId === null) {
        issue(ctx, 'nutrition_plans.json', number, 'warning', 'food_not_in_library', `${label}: a food is not in the food library. It is kept as written.`);
      }
      items.push({ position: itemPosition, food_name: foodName.value, food_id: foodId, grams, count_unit: countUnit, count });
    }
    if (!name.ok || position === null) continue;
    meals.push({ position, name: name.value, notes: mealNotes.ok ? mealNotes.value : null, items });
  }
  return meals;
}

// Checks one program. Returns it when the structure is usable. The caller decides by the issues recorded since its start.
// Exercises that are not in the library or in exercises.csv are added to the pending list only when the program passes.
function checkProgram(
  ctx: Ctx,
  item: unknown,
  number: number,
  label: string,
  clientsByExternal: Map<string, number>,
  invalidClients: Set<string>,
  exerciseLibrary: Map<string, string>,
  exerciseKnown: Map<string, { name: string; muscle_group: string; equipment: string | null; cue: string | null }>,
): { program: ApplyProgram | null; pending: ApplyExercise[] } {
  const fail = (code: string, message: string) => issue(ctx, 'programs.json', number, 'error', code, `${label}: ${message}`);
  if (!isObject(item)) {
    fail('bad_structure', 'a program must be an object.');
    return { program: null, pending: [] };
  }
  const externalId = typeof item.external_id === 'string' ? item.external_id.trim() : '';
  if (externalId === '') fail('required', 'external_id is required.');
  const client = typeof item.client_external_id === 'string' ? item.client_external_id.trim() : '';
  if (!clientsByExternal.has(client)) {
    fail(invalidClients.has(client) ? 'client_row_skipped' : 'unknown_client', 'client_external_id does not match an imported client.');
  }
  const name = requiredText(typeof item.name === 'string' ? item.name : '', 120);
  if (!name.ok) fail(name.code, 'name is required and up to 120 characters.');
  const startsOn = parseDate(typeof item.starts_on === 'string' ? item.starts_on : '');
  if (!startsOn.ok) fail('bad_date', 'starts_on must be a date like 2026-09-07.');
  const endsOn = parseOptionalDate(typeof item.ends_on === 'string' ? item.ends_on : null);
  if (!endsOn.ok) fail('bad_date', 'ends_on must be a date like 2026-09-20, or empty.');
  if (startsOn.ok && endsOn.ok && endsOn.value !== null && endsOn.value < startsOn.value) fail('bad_dates', 'ends_on is before starts_on.');
  if (startsOn.ok && startsOn.value > ctx.today) fail('future_date', 'starts_on is in the future.');
  const description = optionalText(typeof item.description === 'string' ? item.description : null, 2000);
  if (!description.ok) fail('too_long', 'description is up to 2000 characters.');
  if (!Array.isArray(item.weeks)) {
    fail('bad_structure', 'weeks must be a list.');
    return { program: null, pending: [] };
  }

  const pendingExercises: ApplyExercise[] = [];
  const weeks: ApplyProgram['weeks'] = [];
  const weekNumbers = new Set<number>();
  for (const week of item.weeks) {
    if (!isObject(week)) {
      fail('bad_structure', 'each week must be an object.');
      continue;
    }
    const weekNumber = typeof week.week_number === 'number' && Number.isInteger(week.week_number) && week.week_number >= 1 ? week.week_number : null;
    if (weekNumber === null) fail('bad_number', 'week_number must be a whole number of 1 or more.');
    else if (weekNumbers.has(weekNumber)) fail('duplicate_position', 'week_number is used twice.');
    if (weekNumber !== null) weekNumbers.add(weekNumber);
    const days: ApplyProgram['weeks'][number]['days'] = [];
    const dayNumbers = new Set<number>();
    for (const day of Array.isArray(week.days) ? week.days : []) {
      if (!isObject(day)) {
        fail('bad_structure', 'each day must be an object.');
        continue;
      }
      const dayNumber = typeof day.day_number === 'number' && Number.isInteger(day.day_number) && day.day_number >= 1 ? day.day_number : null;
      if (dayNumber === null) fail('bad_number', 'day_number must be a whole number of 1 or more.');
      else if (dayNumbers.has(dayNumber)) fail('duplicate_position', 'day_number is used twice in a week.');
      if (dayNumber !== null) dayNumbers.add(dayNumber);
      const title = optionalText(typeof day.title === 'string' ? day.title : null, 120);
      const notes = optionalText(typeof day.notes === 'string' ? day.notes : null, 1000);
      if (!title.ok) fail('too_long', 'a day title is up to 120 characters.');
      if (!notes.ok) fail('too_long', 'a day note is up to 1000 characters.');
      const exercises: ApplyProgram['weeks'][number]['days'][number]['exercises'] = [];
      const positions = new Set<number>();
      for (const exercise of Array.isArray(day.exercises) ? day.exercises : []) {
        if (!isObject(exercise)) {
          fail('bad_structure', 'each exercise must be an object.');
          continue;
        }
        const position = typeof exercise.position === 'number' && Number.isInteger(exercise.position) && exercise.position >= 0 ? exercise.position : null;
        if (position === null) fail('bad_number', 'position must be a whole number of 0 or more.');
        else if (positions.has(position)) fail('duplicate_position', 'position is used twice in a day.');
        if (position !== null) positions.add(position);
        const exerciseName = requiredText(typeof exercise.exercise_name === 'string' ? exercise.exercise_name : '', 80);
        if (!exerciseName.ok) fail(exerciseName.code, 'exercise_name is required and up to 80 characters.');
        const sets = typeof exercise.sets === 'number' && Number.isInteger(exercise.sets) && exercise.sets >= 1 && exercise.sets <= 20 ? exercise.sets : null;
        if (sets === null) fail('out_of_range', 'sets must be a whole number from 1 to 20.');
        const reps = optionalText(typeof exercise.reps === 'string' ? exercise.reps : null, 20);
        if (!reps.ok) fail('too_long', 'reps is up to 20 characters.');
        const rest = exercise.rest_seconds;
        const restOk = rest === undefined || rest === null || (typeof rest === 'number' && Number.isInteger(rest) && rest >= 0 && rest <= 900);
        if (!restOk) fail('out_of_range', 'rest_seconds must be a whole number from 0 to 900.');
        const note = optionalText(typeof exercise.notes === 'string' ? exercise.notes : null, 500);
        if (!note.ok) fail('too_long', 'an exercise note is up to 500 characters.');
        // A missing exercise is created with a placeholder group, and the report lists it.
        const key = exerciseName.ok ? matchKey(exerciseName.value) : '';
        if (exerciseName.ok && !exerciseLibrary.has(key) && !exerciseKnown.has(key) && !pendingExercises.some((p) => matchKey(p.name) === key)) {
          pendingExercises.push({ name: tidyName(exerciseName.value), muscle_group: 'Full body', equipment: null, cue: null });
        }
        exercises.push({
          position: position ?? -1,
          exercise_name: exerciseName.ok ? (exerciseKnown.get(key)?.name ?? exerciseLibrary.get(key) ?? pendingExercises.find((p) => matchKey(p.name) === key)?.name ?? tidyName(exerciseName.value)) : '',
          sets: sets ?? 0,
          reps: reps.ok ? reps.value : null,
          rest_seconds: rest === undefined || rest === null ? null : (rest as number),
          notes: note.ok ? note.value : null,
        });
      }
      days.push({ day_number: dayNumber ?? -1, title: title.ok ? title.value : null, notes: notes.ok ? notes.value : null, exercises });
    }
    weeks.push({ week_number: weekNumber ?? -1, days });
  }

  if (!name.ok || !startsOn.ok || !endsOn.ok) return { program: null, pending: [] };
  // Errors recorded above make the caller skip the program. The caller queues the pending exercises for a clean one.
  const program: ApplyProgram = {
    row: number,
    external_id: externalId,
    client_external_id: client,
    name: name.value,
    starts_on: startsOn.value,
    ends_on: endsOn.value,
    description: description.ok ? description.value : null,
    weeks,
  };
  return { program, pending: pendingExercises };
}
