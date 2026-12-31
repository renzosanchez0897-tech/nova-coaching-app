import { parseDecimal, parseWhole } from './input';
import type { WeightUnit } from './constants';
import { WEIGHT_RANGE } from './checkin';

// The daily log (build phase C4). Weight is entered in the client's unit and stored in kg; every other value is as typed.

export const SLEEP_MAX_HOURS = 24;
export const SCALE_MIN = 1;
export const SCALE_MAX = 10;
export const DAILY_NOTES_MAX = 1000;

const KG_PER_LB = 0.45359237;

// Pounds to kilograms, rounded to two decimals (the database stores two).
export function weightToKg(value: number, unit: WeightUnit): number {
  if (unit === 'kg') return Math.round(value * 100) / 100;
  return Math.round(value * KG_PER_LB * 100) / 100;
}

export type DailyLogInput = {
  weight: string;
  weightUnit: WeightUnit;
  sleep: string;
  energy: string;
  mood: string;
  notes: string;
};

export type DailyLogValues = {
  weightKg: number | null;
  sleepHours: number | null;
  energy: number | null;
  mood: number | null;
  notes: string | null;
};

export type DailyLogResult = { ok: true; value: DailyLogValues } | { ok: false; errors: Partial<Record<keyof DailyLogInput, string>> };

// Every field is optional. A value that is typed must be valid; a blank one is saved as no value.
export function validateDailyLog(input: DailyLogInput): DailyLogResult {
  const errors: Partial<Record<keyof DailyLogInput, string>> = {};

  let weightKg: number | null = null;
  if (input.weight !== '') {
    const range = WEIGHT_RANGE[input.weightUnit];
    const weight = parseDecimal(input.weight, 1);
    if (weight === null || weight < range.min || weight > range.max) {
      errors.weight = `Enter a weight from ${range.min} to ${range.max} ${input.weightUnit}, with at most one decimal.`;
    } else {
      weightKg = weightToKg(weight, input.weightUnit);
    }
  }

  let sleepHours: number | null = null;
  if (input.sleep !== '') {
    const sleep = parseDecimal(input.sleep, 1);
    if (sleep === null || sleep > SLEEP_MAX_HOURS) errors.sleep = `Enter hours from 0 to ${SLEEP_MAX_HOURS}, with at most one decimal.`;
    else sleepHours = sleep;
  }

  const scale = (raw: string, label: string): number | null => {
    if (raw === '') return null;
    const value = parseWhole(raw);
    if (value === null || value < SCALE_MIN || value > SCALE_MAX) {
      errors[label === 'energy' ? 'energy' : 'mood'] = `Choose a whole number from ${SCALE_MIN} to ${SCALE_MAX}.`;
      return null;
    }
    return value;
  };
  const energy = scale(input.energy, 'energy');
  const mood = scale(input.mood, 'mood');

  if (input.notes.length > DAILY_NOTES_MAX) errors.notes = `Keep the note to ${DAILY_NOTES_MAX} characters.`;

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: {
      weightKg,
      sleepHours,
      energy,
      mood,
      notes: input.notes.trim() === '' ? null : input.notes.trim(),
    },
  };
}
