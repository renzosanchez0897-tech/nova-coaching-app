import { isMuscleGroup, type MuscleGroup } from './constants';

export const EXERCISE_NAME_MAX = 80;
export const EXERCISE_EQUIPMENT_MAX = 80;
export const EXERCISE_CUE_MAX = 140;

export type ExerciseInput = { name: string; muscleGroup: string; equipment: string; cue: string };

export type ExerciseField = 'name' | 'muscleGroup' | 'equipment' | 'cue';

export type ExerciseValidation =
  | { ok: true; value: { name: string; muscleGroup: MuscleGroup; equipment: string | null; cue: string | null } }
  | { ok: false; errors: Partial<Record<ExerciseField, string>> };

export function validateExercise(input: ExerciseInput): ExerciseValidation {
  const errors: Partial<Record<ExerciseField, string>> = {};
  const name = input.name.trim();
  const equipment = input.equipment.trim();
  const cue = input.cue.trim();

  if (name === '') errors.name = 'Enter an exercise name.';
  else if (name.length > EXERCISE_NAME_MAX) errors.name = `Use ${EXERCISE_NAME_MAX} characters or fewer.`;

  if (!isMuscleGroup(input.muscleGroup)) errors.muscleGroup = 'Choose a muscle group.';

  if (equipment.length > EXERCISE_EQUIPMENT_MAX) errors.equipment = `Use ${EXERCISE_EQUIPMENT_MAX} characters or fewer.`;
  if (cue.length > EXERCISE_CUE_MAX) errors.cue = `Use ${EXERCISE_CUE_MAX} characters or fewer.`;

  if (Object.keys(errors).length > 0 || !isMuscleGroup(input.muscleGroup)) {
    return { ok: false, errors };
  }
  return {
    ok: true,
    value: {
      name,
      muscleGroup: input.muscleGroup,
      equipment: equipment === '' ? null : equipment,
      cue: cue === '' ? null : cue,
    },
  };
}
