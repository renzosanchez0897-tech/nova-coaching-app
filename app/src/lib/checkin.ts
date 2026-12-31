import { parseDecimal } from './input';
import type { WeightUnit } from './constants';

export const ENERGY_MIN = 1;
export const ENERGY_MAX = 5;
export const CHECKIN_NOTES_MAX = 1000;

// Same limits as the check_ins table constraints. Pounds have their own range.
export const WEIGHT_RANGE: Record<WeightUnit, { min: number; max: number }> = {
  kg: { min: 20, max: 500 },
  lb: { min: 45, max: 1100 },
};

const KG_PER_LB = 0.45359237;

export function isValidEnergy(value: number): boolean {
  return Number.isInteger(value) && value >= ENERGY_MIN && value <= ENERGY_MAX;
}

export type CheckInInput = { weight: string; unit: WeightUnit; energy: string; notes: string };

export type CheckInErrors = { weight?: string; energy?: string; notes?: string };

export type CheckInValidation =
  | { ok: true; value: { weight: number; energy: number; notes: string | null } }
  | { ok: false; errors: CheckInErrors };

export function validateCheckIn(input: CheckInInput): CheckInValidation {
  const errors: CheckInErrors = {};
  const range = WEIGHT_RANGE[input.unit];

  const weight = parseDecimal(input.weight.trim(), 1);
  if (weight === null) {
    errors.weight = 'Enter your weight with at most one decimal place.';
  } else if (weight < range.min || weight > range.max) {
    errors.weight = `Weight must be from ${range.min} to ${range.max} ${input.unit}.`;
  }

  const energy = /^[1-5]$/.test(input.energy) ? Number(input.energy) : NaN;
  if (!isValidEnergy(energy)) {
    errors.energy = `Choose an energy level from ${ENERGY_MIN} to ${ENERGY_MAX}.`;
  }

  const notes = input.notes.trim();
  if (notes.length > CHECKIN_NOTES_MAX) {
    errors.notes = `Notes can be up to ${CHECKIN_NOTES_MAX} characters.`;
  }

  if (errors.weight || errors.energy || errors.notes || weight === null) {
    return { ok: false, errors };
  }
  return { ok: true, value: { weight, energy, notes: notes === '' ? null : notes } };
}

export function convertWeight(value: number, from: WeightUnit, to: WeightUnit): number {
  if (from === to) return value;
  const converted = from === 'kg' ? value / KG_PER_LB : value * KG_PER_LB;
  return Math.round(converted * 10) / 10;
}

// Change from the previous week's check-in, in the current check-in's unit. Null if there is no previous one.
export function weightChange(
  current: { weight: number; unit: WeightUnit },
  previous: { weight: number; unit: WeightUnit } | null,
): number | null {
  if (!previous) return null;
  const previousInUnit = convertWeight(previous.weight, previous.unit, current.unit);
  return Math.round((current.weight - previousInUnit) * 10) / 10;
}
