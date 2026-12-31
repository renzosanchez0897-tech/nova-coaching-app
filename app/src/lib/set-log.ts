import { parseDecimal, parseWhole } from './input';

export const REPS_DONE_MIN = 0;
export const REPS_DONE_MAX = 100;
export const SET_WEIGHT_MAX = 2000;

export type SetLogInput = {
  setNumber: number;
  sets: number;
  reps: string;
  weight: string;
  done: boolean;
};

export type SetLogValidation =
  | { ok: true; value: { setNumber: number; repsDone: number | null; weight: number | null; done: boolean } }
  | { ok: false; error: string };

// reps and weight are optional until a set is marked done. Done needs reps.
export function validateSetLog(input: SetLogInput): SetLogValidation {
  if (!Number.isInteger(input.setNumber) || input.setNumber < 1 || input.setNumber > input.sets) {
    return { ok: false, error: 'That set does not exist for this exercise.' };
  }

  let repsDone: number | null = null;
  if (input.reps.trim() !== '') {
    repsDone = parseWhole(input.reps.trim());
    if (repsDone === null || repsDone < REPS_DONE_MIN || repsDone > REPS_DONE_MAX) {
      return { ok: false, error: `Reps must be a whole number from ${REPS_DONE_MIN} to ${REPS_DONE_MAX}.` };
    }
  }

  let weight: number | null = null;
  if (input.weight.trim() !== '') {
    weight = parseDecimal(input.weight.trim(), 1);
    if (weight === null || weight > SET_WEIGHT_MAX) {
      return { ok: false, error: `Weight must be a number from 0 to ${SET_WEIGHT_MAX}, with at most one decimal.` };
    }
  }

  if (input.done && repsDone === null) {
    return { ok: false, error: 'Enter reps before marking the set done.' };
  }

  return { ok: true, value: { setNumber: input.setNumber, repsDone, weight, done: input.done } };
}

// The client's rating of a set, from 1 to 10. Blank means no rating was given.
export function validateRpe(raw: string | undefined): { ok: true; value: number | null } | { ok: false; error: string } {
  const text = (raw ?? '').trim();
  if (text === '') return { ok: true, value: null };
  const value = parseWhole(text);
  if (value === null || value < 1 || value > 10) return { ok: false, error: 'RPE must be a whole number from 1 to 10.' };
  return { ok: true, value };
}
