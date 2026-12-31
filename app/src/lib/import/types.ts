// Shared shapes for the importer: what a dry run reports, what an apply sends, and what the lookups return.

export const DATA_TYPES = [
  'clients',
  'body_metrics',
  'check_ins',
  'check_in_answers',
  'check_in_media',
  'intake_answers',
  'exercises',
  'programs',
  'nutrition_targets',
  'meal_plans',
  'nutrition_logs',
  'workout_logs',
  'supplements',
  'supplement_assignments',
  'habit_answers',
  'coach_notes',
] as const;
export type DataType = (typeof DATA_TYPES)[number];

export type Severity = 'error' | 'warning';

// One problem with one row. The message names columns, never values.
export type ImportIssue = {
  file: string;
  row: number | null;
  severity: Severity;
  code: string;
  message: string;
  // The client's external_id, for the client rows the coach acts on (under-18 and conflicts). A code, not a name.
  externalId?: string;
  // The client the row belongs to: its client column, or for clients.csv its own external_id. For the migration report.
  clientExternalId?: string;
};

export type FileProblem = { file: string; code: string; message: string };

export type TypeCount = { rows: number; ready: number; errors: number; warnings: number };

// Files and parts that the importer lists but does not write yet. Nothing is written for them.
export type UnsupportedItem = { file: string; reason: string };

export type PhotoCount = { found: number; ready: number; pendingUpload: number; skippedVideo: number };

// A photo that passed every check. The upload step reads its bytes from the zip at `entry`.
export type PhotoItem = {
  row: number;
  externalId: string;
  checkInExternalId: string;
  clientExternalId: string;
  entry: string;
  relativePath: string;
  mime: string;
  size: number;
};

// An exercise the import creates, with the muscle group it is stored with (Unassigned, a group from the file, or Full body
// for a program or workout placeholder).
export type CreatedExercise = { name: string; muscle_group: string };

// How the names in the file matched the library. Exercises: the rows that pass, and how many matched a library row or were
// created (matched + created = rows). Foods: the rows that pass, how many matched a food, and how many were kept as text
// (no food is ever created). Placeholders: exercises created as Full body for a program or workout reference.
export type MatchCounts = {
  exercises: { rows: number; matched: number; created: number };
  foods: { rows: number; matched: number; matchedByAlias: number; keptAsText: number; created: number };
  placeholders: number;
};

export type ImportPlan = {
  canApply: boolean;
  matching: MatchCounts;
  fileProblems: FileProblem[];
  counts: Record<DataType, TypeCount>;
  clients: { new: number; matched: number };
  photos: PhotoCount;
  photoItems: PhotoItem[];
  exercisesToCreate: string[];
  unsupported: UnsupportedItem[];
  issues: ImportIssue[];
  payload: ApplyPayload;
};

// The rows the apply step writes. Only rows that passed the dry run are here. Every item has its spreadsheet row
// number (or the JSON item's external_id), so an apply message can point at the source without naming the person.
export type ApplyClient = {
  row: number;
  external_id: string;
  name: string;
  email: string | null;
  phone: string | null;
  birth_date: string | null;
  sex: string | null;
  start_date: string | null;
  goal: string | null;
  package: string | null;
  unit_pref: 'kg' | 'lb';
  timezone: string | null;
  needs_dob: boolean;
  phase: string | null;
  checkin_day: string | null;
  checkin_every_weeks: number | null;
};

export type ApplyBodyMetric = {
  row: number;
  external_id: string;
  client_external_id: string;
  metric: string;
  measured_on: string;
  original_value: number;
  original_unit: string;
  canonical_value: number;
};

export type ApplyCheckIn = {
  row: number;
  external_id: string;
  client_external_id: string;
  form_id: string | null;
  form_title: string;
  submitted_on: string;
  submitted_at: string | null;
};

export type ApplyCheckInAnswer = {
  row: number;
  external_id: string;
  check_in_external_id: string;
  position: number;
  question_text: string;
  answer_text: string | null;
  answer_number: number | null;
};

export type ApplyIntakeAnswer = {
  row: number;
  external_id: string;
  submission_external_id: string;
  position: number;
  question_text: string;
  answer_text: string | null;
  answer_number: number | null;
};

export type ApplyIntake = {
  row: number;
  external_id: string;
  client_external_id: string;
  form_title: string;
  submitted_on: string;
};

export type ApplyProgramExercise = {
  position: number;
  exercise_name: string;
  sets: number;
  reps: string | null;
  rest_seconds: number | null;
  notes: string | null;
};

export type ApplyProgram = {
  row: number;
  external_id: string;
  client_external_id: string;
  name: string;
  starts_on: string;
  ends_on: string | null;
  description: string | null;
  weeks: {
    week_number: number;
    days: {
      day_number: number;
      title: string | null;
      notes: string | null;
      exercises: ApplyProgramExercise[];
    }[];
  }[];
};

export type ApplyNutritionTarget = {
  row: number;
  external_id: string;
  client_external_id: string;
  starts_on: string;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
};

export type ApplyExercise = {
  name: string;
  muscle_group: string;
  equipment: string | null;
  cue: string | null;
};

// An item is grams, or a count in pieces or servings. A row needs one of the two (the planner checks it).
export type ApplyMealItem = {
  position: number;
  food_name: string;
  food_id: string | null;
  grams: number | null;
  count_unit: 'piece' | 'serving' | null;
  count: number | null;
};

export type ApplyMeal = {
  position: number;
  name: string;
  notes: string | null;
  items: ApplyMealItem[];
};

// A meal plan from nutrition_plans.json. Read-only history. Name and dates are kept as the import gave them.
export type ApplyMealPlan = {
  row: number;
  external_id: string;
  client_external_id: string;
  name: string;
  starts_on: string;
  day_type: 'training' | 'rest' | null;
  notes: string | null;
  meals: ApplyMeal[];
};

export type ApplyNutritionLog = {
  row: number;
  external_id: string;
  client_external_id: string;
  log_date: string;
  meal_name: string | null;
  food_name: string;
  food_id: string | null;
  grams: number;
};

export type ApplyWorkoutLog = {
  row: number;
  external_id: string;
  client_external_id: string;
  performed_on: string;
  exercise_name: string;
  set_number: number;
  reps_done: number | null;
  weight: number | null;
  weight_unit: 'kg' | 'lb' | null;
};

// The supplement library. Only the library row is written; assignments are not imported.
export type ApplySupplement = {
  row: number;
  external_id: string;
  name: string;
  default_dose: string | null;
  notes: string | null;
};

// A supplement assignment from supplement_assignments.csv. The supplement is named by its external id, or by its name.
export type ApplySupplementAssignment = {
  row: number;
  external_id: string;
  client_external_id: string;
  supplement_external_id: string | null;
  supplement_name: string | null;
  dose: string;
  timing: string | null;
  starts_on: string;
  ends_on: string | null;
};

// A habit answer from habit_answers.csv, written to imported_habit_answers. Read-only history.
export type ApplyHabitAnswer = {
  row: number;
  external_id: string;
  client_external_id: string;
  log_date: string;
  question_text: string;
  answer_text: string | null;
  answer_number: number | null;
};

// A coach note from coach_notes.csv, written to client_coach_notes. The body is the note's text.
export type ApplyCoachNote = {
  row: number;
  external_id: string;
  client_external_id: string;
  body: string;
  log_date: string;
};

// A note the account already holds, for the duplicate check. Read through the coach's own session.
export type ExistingCoachNote = {
  client_id: string;
  body: string;
  import_source: string | null;
  external_id: string | null;
};

export type ApplyPayload = {
  meal_plans: ApplyMealPlan[];
  nutrition_logs: ApplyNutritionLog[];
  workout_logs: ApplyWorkoutLog[];
  supplements: ApplySupplement[];
  clients: ApplyClient[];
  body_metrics: ApplyBodyMetric[];
  check_ins: ApplyCheckIn[];
  check_in_answers: ApplyCheckInAnswer[];
  intakes: ApplyIntake[];
  intake_answers: ApplyIntakeAnswer[];
  exercises: ApplyExercise[];
  programs: ApplyProgram[];
  nutrition_targets: ApplyNutritionTarget[];
  supplement_assignments: ApplySupplementAssignment[];
  habit_answers: ApplyHabitAnswer[];
  coach_notes: ApplyCoachNote[];
};

// What the importer needs to know about the account's existing rows. Read through the coach's own session.
export type ExistingClient = {
  id: string;
  import_source: string | null;
  external_id: string | null;
  email: string | null;
  status: 'invited' | 'active' | 'imported';
};

// The library rows and the habit answers the importer checks against. Read through the coach's own session.
export type ExistingSupplement = {
  id: string;
  name: string;
  import_source: string | null;
  external_id: string | null;
};

export type ExistingHabitAnswer = {
  client_id: string;
  log_date: string;
  question_text: string;
  import_source: string | null;
  external_id: string | null;
};

export type ImportReader = {
  clients(): Promise<ExistingClient[]>;
  exerciseNames(): Promise<string[]>;
  forms(): Promise<{ id: string; title: string; type: string }[]>;
  foods(): Promise<{ id: string; name: string }[]>;
  supplements(): Promise<ExistingSupplement[]>;
  habitAnswers(): Promise<ExistingHabitAnswer[]>;
  coachNotes(): Promise<ExistingCoachNote[]>;
  // The account's aliases for food names: a name with no exact library match is looked up here.
  foodAliases(): Promise<{ alias: string; food_id: string }[]>;
};

// The database calls. The app passes the coach's session client; the tests pass a PGlite session as the same coach.
export type RpcCall = (
  name: 'import_apply' | 'import_rollback' | 'import_media_record' | 'import_media_paths' | 'import_save_report',
  args: Record<string, unknown>,
) => Promise<{ data: unknown; error: { message: string } | null }>;

export type ImportCounts = Record<string, Record<string, number>>;
