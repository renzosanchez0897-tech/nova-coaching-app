import { convertWeight } from './checkin';
import { isAdult } from './age';
import type { WeightUnit } from './constants';

// The client's settings (build phase C1). Stored values are canonical: weight in kg, body measurements in cm,
// temperature in °C, distance in km. Only the display changes with the client's units, so changing a unit never
// changes a stored value.

export const BODY_UNITS = ['cm', 'in'] as const;
export type BodyUnit = (typeof BODY_UNITS)[number];

export const TEMPERATURE_UNITS = ['c', 'f'] as const;
export type TemperatureUnit = (typeof TEMPERATURE_UNITS)[number];

export const DISTANCE_UNITS = ['km', 'mi'] as const;
export type DistanceUnit = (typeof DISTANCE_UNITS)[number];

const CM_PER_IN = 2.54;
const KM_PER_MI = 1.609344;

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

// A stored kg value in the client's weight unit. Uses the same rounding as the check-ins.
export function weightForDisplay(kg: number, unit: WeightUnit): number {
  return convertWeight(kg, 'kg', unit);
}

export function bodyForDisplay(cm: number, unit: BodyUnit): number {
  return unit === 'cm' ? round1(cm) : round1(cm / CM_PER_IN);
}

export function temperatureForDisplay(celsius: number, unit: TemperatureUnit): number {
  return unit === 'c' ? round1(celsius) : round1((celsius * 9) / 5 + 32);
}

export function distanceForDisplay(km: number, unit: DistanceUnit): number {
  return unit === 'km' ? round1(km) : round1(km / KM_PER_MI);
}

// The daily log reminder: follow the coach's setting, none, or a time on a 15-minute slot (00:00 to 23:45).
export const REMINDER_FOLLOW_COACH = 'follow_coach';
export const REMINDER_NONE = 'none';
const REMINDER_SLOT = /^([01][0-9]|2[0-3]):(00|15|30|45)$/;

export function isReminderValue(value: string): boolean {
  return value === REMINDER_FOLLOW_COACH || value === REMINDER_NONE || REMINDER_SLOT.test(value);
}

// Every slot in the day, for the reminder choice.
export function reminderSlots(): string[] {
  const slots: string[] = [];
  for (let hour = 0; hour < 24; hour += 1) {
    for (const minute of ['00', '15', '30', '45']) slots.push(`${String(hour).padStart(2, '0')}:${minute}`);
  }
  return slots;
}

// A client is in the league when they are 18 or over and have not opted out. A minor is never in the league,
// whatever the stored opt-out says.
export function inLeague(birthDate: string | null, leagueOptOut: boolean, today: string): boolean {
  return !leagueOptOut && isAdult(birthDate, today);
}

// The purposes that need their own permission. Wellness is recorded separately (accept_consent).
export const CONSENT_PURPOSES = ['ai', 'health_sync', 'recording', 'marketing', 'sharing'] as const;
export type ConsentPurpose = (typeof CONSENT_PURPOSES)[number];

export function isConsentPurpose(value: string): value is ConsentPurpose {
  return (CONSENT_PURPOSES as readonly string[]).includes(value);
}

export const PRIVACY_REQUEST_KINDS = ['access', 'correction', 'export', 'deletion', 'withdrawal'] as const;
export type PrivacyRequestKind = (typeof PRIVACY_REQUEST_KINDS)[number];

export function isPrivacyRequestKind(value: string): value is PrivacyRequestKind {
  return (PRIVACY_REQUEST_KINDS as readonly string[]).includes(value);
}
