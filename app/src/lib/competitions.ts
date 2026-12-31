import { isIsoDate } from './dates';
import { parseWhole } from './input';

// Competitions on the coach's calendar. A competition is added with a name, a date and an optional place. After the date
// the coach records the result (placing, time or score) and a grade from 1 to 10. A blank grade means not graded yet.

export const NAME_MAX = 80;
export const LOCATION_MAX = 120;
export const RESULT_MAX = 80;
export const GRADE_MIN = 1;
export const GRADE_MAX = 10;

export type CompetitionInput = { name: string; eventDate: string; location: string };
export type CompetitionValues = { name: string; eventDate: string; location: string | null };
export type CompetitionErrors = Partial<Record<keyof CompetitionInput, string>>;

// Checks a new competition. Values are trimmed before this is called.
export function validateCompetition(input: CompetitionInput): { ok: true; value: CompetitionValues } | { ok: false; errors: CompetitionErrors } {
  const errors: CompetitionErrors = {};
  if (input.name === '' || input.name.length > NAME_MAX) errors.name = `Enter a name, up to ${NAME_MAX} characters.`;
  if (!isIsoDate(input.eventDate)) errors.eventDate = 'Enter a date.';
  if (input.location.length > LOCATION_MAX) errors.location = `Keep the place to ${LOCATION_MAX} characters.`;
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: { name: input.name, eventDate: input.eventDate, location: input.location === '' ? null : input.location },
  };
}

export type GradeInput = { result: string; grade: string };
export type GradeValues = { result: string | null; grade: number | null };
export type GradeErrors = Partial<Record<keyof GradeInput, string>>;

// Checks a result and grade. A blank grade clears the grade; a grade that is typed must be a whole number from 1 to 10.
export function validateGrade(input: GradeInput): { ok: true; value: GradeValues } | { ok: false; errors: GradeErrors } {
  const errors: GradeErrors = {};
  if (input.result.length > RESULT_MAX) errors.result = `Keep the result to ${RESULT_MAX} characters.`;
  let grade: number | null = null;
  if (input.grade !== '') {
    const parsed = parseWhole(input.grade);
    if (parsed === null || parsed < GRADE_MIN || parsed > GRADE_MAX) {
      errors.grade = `Choose a grade from ${GRADE_MIN} to ${GRADE_MAX}.`;
    } else {
      grade = parsed;
    }
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, value: { result: input.result === '' ? null : input.result, grade } };
}
