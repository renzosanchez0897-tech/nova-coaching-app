import type { DataType } from './types';

// Labels and fixed paths for the import pages. Plain words for the coach.

export const IMPORT_TEMPLATE_HREF = '/templates/import-sample.zip';

// Clients who came in through an import show this until someone invites them. Nothing is sent to them.
export function clientStatusLabel(status: string): string {
  if (status === 'active') return 'Active';
  if (status === 'imported') return 'Imported · not invited';
  return 'Invited';
}

export const TYPE_LABELS: Record<DataType, string> = {
  clients: 'Clients',
  body_metrics: 'Body measurements',
  check_ins: 'Check-ins',
  check_in_answers: 'Check-in answers',
  check_in_media: 'Photos',
  intake_answers: 'Intake answers',
  exercises: 'Exercises',
  programs: 'Programs',
  nutrition_targets: 'Nutrition targets',
  meal_plans: 'Meal plans',
  nutrition_logs: 'Nutrition logs',
  workout_logs: 'Workout logs',
  supplements: 'Supplement library',
  supplement_assignments: 'Supplement assignments',
  habit_answers: 'Habit answers',
  coach_notes: 'Coach notes',
};

// The client's phase, in plain words. Null (not given) shows nothing.
export const PHASE_LABELS: Record<string, string> = {
  active: 'Active',
  paused: 'Paused',
  finished: 'Finished',
  on_hold: 'On hold',
  imported: 'Imported',
};

export function clientPhaseLabel(phase: string | null | undefined): string | null {
  return phase ? (PHASE_LABELS[phase] ?? null) : null;
}

export function batchStatusLabel(status: string): string {
  if (status === 'applied') return 'Imported';
  if (status === 'rolled_back') return 'Rolled back';
  if (status === 'failed') return 'Failed';
  return 'Checked only';
}
