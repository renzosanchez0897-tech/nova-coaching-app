import { addDays } from '@/lib/dates';

// A check-in is saved for the week that starts on weekStart. The week is allowed when it starts no later than tomorrow on the
// server's calendar. The server runs on UTC, and a device is at most one calendar day ahead of UTC, so a Monday check-in sent
// just after midnight on a device east of UTC is still allowed. Any later week is in the future and is refused.
export function isAllowedCheckInWeek(weekStart: string, serverToday: string): boolean {
  return weekStart <= addDays(serverToday, 1);
}
