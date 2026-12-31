import { isIsoDate } from '@/lib/dates';

// Ages for ISO dates (YYYY-MM-DD). Arithmetic is on the calendar dates, so the time zone never shifts a day.
// Decision 4: clients must be 18 or over. The database enforces the same rule in add_client.
export const MIN_CLIENT_AGE = 18;

export type BirthDateProblem = 'missing' | 'invalid' | 'future' | 'under_minimum';

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

// The birthday in a given year. A 29 February birthday falls on 1 March in years without a 29 February.
export function birthdayInYear(birthDate: string, year: number): string {
  const month = birthDate.slice(5, 7);
  const day = birthDate.slice(8, 10);
  if (month === '02' && day === '29' && !isLeapYear(year)) return `${year}-03-01`;
  return `${String(year).padStart(4, '0')}-${month}-${day}`;
}

// Whole years completed by onDate. Both arguments must be valid ISO dates with birthDate on or before onDate.
export function ageOn(birthDate: string, onDate: string): number {
  const year = Number(onDate.slice(0, 4));
  let age = year - Number(birthDate.slice(0, 4));
  if (birthdayInYear(birthDate, year) > onDate) age -= 1;
  return age;
}

// Returns why a birth date cannot be used for a client, or null when it is acceptable.
export function birthDateProblem(
  birthDate: string | null | undefined,
  today: string,
  minAge: number = MIN_CLIENT_AGE,
): BirthDateProblem | null {
  if (!birthDate) return 'missing';
  if (!isIsoDate(birthDate) || !isIsoDate(today)) return 'invalid';
  if (birthDate > today) return 'future';
  if (ageOn(birthDate, today) < minAge) return 'under_minimum';
  return null;
}

// True when the birth date is present, valid, not in the future, and the person is at least minAge on today.
export function isAdult(birthDate: string | null | undefined, today: string, minAge: number = MIN_CLIENT_AGE): boolean {
  return birthDateProblem(birthDate, today, minAge) === null;
}
