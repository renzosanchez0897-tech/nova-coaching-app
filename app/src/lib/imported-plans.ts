// "Use as current plan": the shapes the two copy functions return, read into plain values for the coach's screen.
// The database answers with a JSON object. Nothing here reads the database: the parsers only check and reshape.

export type CopyProblem = { day: number | null; exercise: string | null; reason: string };

export type ProgramPreview = {
  committed: false;
  workouts: number;
  assignments: number;
  exercises: number;
  firstDate: string;
  lastDate: string;
  existingCopies: number;
  notesNotCopied: number;
};

export type ProgramCopied = {
  committed: true;
  workouts: number;
  assignments: number;
  notesNotCopied: number;
  items: { name: string; assignedOn: string }[];
};

export type MealTarget = { kcal: number; proteinG: number; carbsG: number; fatG: number; startsOn: string };

export type MealPreview = {
  committed: false;
  start: string;
  target: MealTarget;
  currentPlan: { kcalTarget: number; assignedOn: string } | null;
  meals: number;
  items: number;
  foodsByAlias: number;
};

export type MealCopied = {
  committed: true;
  meals: number;
  items: number;
  endedPlanId: string | null;
  target: MealTarget;
};

// A blocked copy carries the plain message and the lists the coach needs to fix the source.
export type Blocked = { ok: false; message: string; unmatched: string[]; countItems: string[]; problems: CopyProblem[] };

export type ProgramOutcome = ({ ok: true } & (ProgramPreview | ProgramCopied)) | Blocked;
export type MealOutcome = ({ ok: true } & (MealPreview | MealCopied)) | Blocked;

const UNREADABLE = 'The answer could not be read. Nothing was confirmed.';

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function texts(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function count(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function problems(value: unknown): CopyProblem[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const row = asRecord(item);
    if (!row) return [];
    return [{
      day: typeof row.day === 'number' ? row.day : null,
      exercise: typeof row.exercise === 'string' ? row.exercise : null,
      reason: text(row.reason),
    }];
  });
}

function blocked(raw: Record<string, unknown>, unmatched: string[], countItems: string[]): Blocked {
  return {
    ok: false,
    message: text(raw.message) || 'Nothing was written.',
    unmatched,
    countItems,
    problems: problems(raw.problems),
  };
}

export function parseProgramOutcome(raw: unknown): ProgramOutcome {
  const row = asRecord(raw);
  if (!row) return { ok: false, message: UNREADABLE, unmatched: [], countItems: [], problems: [] };
  if (row.ok !== true) return blocked(row, texts(row.unmatched_exercises), []);
  if (row.committed === true) {
    const items = Array.isArray(row.items)
      ? row.items.flatMap((item) => {
          const entry = asRecord(item);
          return entry ? [{ name: text(entry.name), assignedOn: text(entry.assigned_on) }] : [];
        })
      : [];
    return {
      ok: true,
      committed: true,
      workouts: count(row.workouts),
      assignments: count(row.assignments),
      notesNotCopied: count(row.notes_not_copied),
      items,
    };
  }
  return {
    ok: true,
    committed: false,
    workouts: count(row.workouts),
    assignments: count(row.assignments),
    exercises: count(row.exercises),
    firstDate: text(row.first_date),
    lastDate: text(row.last_date),
    existingCopies: count(row.existing_copies),
    notesNotCopied: count(row.notes_not_copied),
  };
}

function target(value: unknown): MealTarget {
  const row = asRecord(value) ?? {};
  return {
    kcal: count(row.kcal),
    proteinG: count(row.protein_g),
    carbsG: count(row.carbs_g),
    fatG: count(row.fat_g),
    startsOn: text(row.starts_on),
  };
}

export function parseMealOutcome(raw: unknown): MealOutcome {
  const row = asRecord(raw);
  if (!row) return { ok: false, message: UNREADABLE, unmatched: [], countItems: [], problems: [] };
  if (row.ok !== true) return blocked(row, texts(row.unmatched_foods), texts(row.count_items));
  if (row.committed === true) {
    return {
      ok: true,
      committed: true,
      meals: count(row.meals),
      items: count(row.items),
      endedPlanId: typeof row.ended_plan_id === 'string' ? row.ended_plan_id : null,
      target: target(row.target),
    };
  }
  const current = asRecord(row.current_plan);
  return {
    ok: true,
    committed: false,
    start: text(row.start),
    target: target(row.target),
    currentPlan: current ? { kcalTarget: count(current.kcal_target), assignedOn: text(current.assigned_on) } : null,
    meals: count(row.meals),
    items: count(row.items),
    foodsByAlias: count(row.foods_by_alias),
  };
}

// The text on the confirmation step. It says what is created, and what is not copied yet.
export function programConfirmation(preview: ProgramPreview, programName: string): string[] {
  const lines = [
    `This creates ${preview.workouts} workout${preview.workouts === 1 ? '' : 's'}, named "${programName}, day 1" to "${programName}, day ${preview.workouts}", and ${preview.assignments} assignment${preview.assignments === 1 ? '' : 's'}, from ${preview.firstDate} to ${preview.lastDate}.`,
    'Nothing is sent to the client.',
  ];
  if (preview.existingCopies > 0) {
    lines.push(`Your library already has ${preview.existingCopies} earlier cop${preview.existingCopies === 1 ? 'y' : 'ies'} of these workouts. This makes another copy, and the earlier copies stay.`);
  }
  if (preview.notesNotCopied > 0) {
    lines.push(`${preview.notesNotCopied} exercise note${preview.notesNotCopied === 1 ? ' is' : 's are'} not copied yet. The app's workouts have no place for them.`);
  }
  return lines;
}

export function mealConfirmation(preview: MealPreview): string[] {
  const lines = [
    `This sets the client's current plan from ${preview.start}: ${preview.target.kcal} kcal, ${preview.meals} meal${preview.meals === 1 ? '' : 's'} and ${preview.items} item${preview.items === 1 ? '' : 's'}.`,
    'Nothing is sent to the client.',
  ];
  lines.push(
    preview.currentPlan
      ? `The current plan, from ${preview.currentPlan.assignedOn}, ends on ${preview.start}. It is kept as history.`
      : 'The client has no current plan, so none ends.',
  );
  if (preview.foodsByAlias > 0) {
    lines.push(`${preview.foodsByAlias} food${preview.foodsByAlias === 1 ? ' is' : 's are'} matched by this account's alias, not by the library name.`);
  }
  lines.push('The day type and the plan notes are not copied yet. The app\'s plans have no place for them.');
  return lines;
}

// One line for a problem: the day, the exercise, and the reason.
export function problemLine(problem: CopyProblem): string {
  const where = [problem.day !== null ? `Day ${problem.day}` : null, problem.exercise].filter(Boolean).join(', ');
  return where ? `${where}: ${problem.reason}` : problem.reason;
}
