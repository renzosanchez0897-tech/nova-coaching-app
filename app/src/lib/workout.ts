import { parseWhole } from './input';

export const WORKOUT_NAME_MAX = 80;
export const WORKOUT_NOTES_MAX = 1000;
export const SETS_MIN = 1;
export const SETS_MAX = 10;
export const REPS_MAX_LENGTH = 20;
export const REST_MIN = 0;
export const REST_MAX = 600;
export const REST_DEFAULT = 90;

export type WorkoutRowInput = {
  exerciseId: string;
  sets: string;
  reps: string;
  restSeconds: string;
};

export type WorkoutInput = { name: string; notes: string; rows: WorkoutRowInput[] };

export type WorkoutRow = { exerciseId: string; sets: number; reps: string; restSeconds: number };

export type WorkoutValidation =
  | { ok: true; value: { name: string; notes: string | null; rows: WorkoutRow[] } }
  | {
      ok: false;
      nameError?: string;
      notesError?: string;
      formError?: string;
      rowErrors: Record<number, string>;
    };

// Validates the whole form. Each bad row gets a message keyed by its index, so the UI can mark that row.
export function validateWorkout(input: WorkoutInput): WorkoutValidation {
  const name = input.name.trim();
  const notes = input.notes.trim();
  const rowErrors: Record<number, string> = {};
  const rows: WorkoutRow[] = [];

  const nameError =
    name === '' ? 'Enter a workout name.' : name.length > WORKOUT_NAME_MAX ? `Use ${WORKOUT_NAME_MAX} characters or fewer.` : undefined;
  const notesError = notes.length > WORKOUT_NOTES_MAX ? `Notes can be up to ${WORKOUT_NOTES_MAX} characters.` : undefined;

  input.rows.forEach((row, index) => {
    const sets = parseWhole(row.sets.trim());
    const reps = row.reps.trim();
    const rest = parseWhole(row.restSeconds.trim());

    if (row.exerciseId === '') {
      rowErrors[index] = 'Choose an exercise.';
    } else if (sets === null || sets < SETS_MIN || sets > SETS_MAX) {
      rowErrors[index] = `Sets must be a whole number from ${SETS_MIN} to ${SETS_MAX}.`;
    } else if (reps === '' || reps.length > REPS_MAX_LENGTH) {
      rowErrors[index] = `Reps must be 1 to ${REPS_MAX_LENGTH} characters, such as 8 or 8-10.`;
    } else if (rest === null || rest < REST_MIN || rest > REST_MAX) {
      rowErrors[index] = `Rest must be a whole number of seconds from ${REST_MIN} to ${REST_MAX}.`;
    } else {
      rows.push({ exerciseId: row.exerciseId, sets, reps, restSeconds: rest });
    }
  });

  const formError = input.rows.length === 0 ? 'Add at least one exercise.' : undefined;

  if (nameError || notesError || formError || Object.keys(rowErrors).length > 0 || rows.length !== input.rows.length) {
    return { ok: false, nameError, notesError, formError, rowErrors };
  }
  return { ok: true, value: { name, notes: notes === '' ? null : notes, rows } };
}

export function moveItem<T>(items: T[], index: number, direction: -1 | 1): T[] {
  const target = index + direction;
  if (target < 0 || target >= items.length) return items;
  const next = items.slice();
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}
