// Dates are ISO strings (YYYY-MM-DD) and all arithmetic is in UTC, so the local time zone never shifts a day.
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(value: string): boolean {
  if (!ISO_DATE_PATTERN.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function addDays(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

// Check-in weeks start on Monday. Sunday belongs to the week that began the previous Monday.
export function weekStartOf(isoDate: string): string {
  const dayOfWeek = new Date(`${isoDate}T00:00:00Z`).getUTCDay();
  const daysSinceMonday = (dayOfWeek + 6) % 7;
  return addDays(isoDate, -daysSinceMonday);
}

// The date on the device, for the client's Today view. Uses local time, not UTC.
export function localIsoDate(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}
