// The cardio box (build phase C-cardio). A coach assigns a session on the client's page; the client marks it done on Today.
// Kept apart from strength workouts, which are assignments.

export const CARDIO_KINDS = ['run', 'walk', 'bike', 'row', 'swim', 'elliptical', 'other'] as const;
export type CardioKind = (typeof CARDIO_KINDS)[number];

export const CARDIO_KIND_LABEL: Record<CardioKind, string> = {
  run: 'Run',
  walk: 'Walk',
  bike: 'Bike',
  row: 'Rowing',
  swim: 'Swim',
  elliptical: 'Elliptical',
  other: 'Other',
};

export const CARDIO_INTENSITIES = ['easy', 'moderate', 'hard'] as const;
export type CardioIntensity = (typeof CARDIO_INTENSITIES)[number];

export function isCardioKind(value: string): value is CardioKind {
  return (CARDIO_KINDS as readonly string[]).includes(value);
}

export function isCardioIntensity(value: string): value is CardioIntensity {
  return (CARDIO_INTENSITIES as readonly string[]).includes(value);
}

// Whole minutes from 1 to 600. Anything else is null.
export function parseMinutes(value: string): number | null {
  if (!/^\d{1,3}$/.test(value)) return null;
  const minutes = Number(value);
  return minutes >= 1 && minutes <= 600 ? minutes : null;
}
