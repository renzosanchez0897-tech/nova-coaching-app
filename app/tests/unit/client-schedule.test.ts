import { describe, expect, it } from 'vitest';
import { CHECKIN_DAYS, checkInRate, checkInStatus, dayOffset, isCheckinDay, latestDate, nextDueOn } from '@/lib/clients/schedule';

// 16 November 2026 is a Monday. 20 November is the Friday the app shows as today in the examples below.

describe('nextDueOn: the chosen day, in the week after the last check-in plus the interval', () => {
  it('a weekly schedule on Friday is due the Friday of the next week', () => {
    expect(nextDueOn('2026-11-16', 'fri', 1)).toBe('2026-11-27');
  });

  it('a check-in on a Wednesday counts from the Monday of its week', () => {
    expect(nextDueOn('2026-11-18', 'mon', 2)).toBe('2026-11-30');
  });

  it('a Sunday check-in keeps its week, and the next one is the Sunday after', () => {
    expect(nextDueOn('2026-11-22', 'sun', 1)).toBe('2026-11-29');
  });

  it('every day of the week has an offset from Monday', () => {
    expect(CHECKIN_DAYS.map(dayOffset)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });
});

describe('checkInStatus: the state the list and the overview show', () => {
  const schedule = { day: 'fri', everyWeeks: 1, lastCheckIn: '2026-11-16' };

  it('is on time before the due day', () => {
    expect(checkInStatus({ ...schedule, today: '2026-11-26' })).toEqual({ state: 'on_time', dueOn: '2026-11-27', lastCheckIn: '2026-11-16' });
  });

  it('is due on the due day itself', () => {
    expect(checkInStatus({ ...schedule, today: '2026-11-27' }).state).toBe('due');
  });

  it('is overdue the day after the due day', () => {
    expect(checkInStatus({ ...schedule, today: '2026-11-28' }).state).toBe('overdue');
  });

  it('has no check-in yet when none was ever sent, and is not counted as overdue', () => {
    expect(checkInStatus({ day: 'fri', everyWeeks: 1, lastCheckIn: null, today: '2026-12-30' })).toEqual({
      state: 'no_check_in',
      dueOn: null,
      lastCheckIn: null,
    });
  });

  it('has no schedule without both a day and an interval', () => {
    expect(checkInStatus({ day: null, everyWeeks: null, lastCheckIn: '2026-11-16', today: '2026-11-28' }).state).toBe('not_scheduled');
    expect(checkInStatus({ day: 'fri', everyWeeks: null, lastCheckIn: '2026-11-16', today: '2026-11-28' }).state).toBe('not_scheduled');
  });

  it('treats an interval outside one to four weeks as no schedule', () => {
    expect(checkInStatus({ day: 'fri', everyWeeks: 5, lastCheckIn: '2026-11-16', today: '2026-11-28' }).state).toBe('not_scheduled');
    expect(checkInStatus({ day: 'fri', everyWeeks: 0, lastCheckIn: '2026-11-16', today: '2026-11-28' }).state).toBe('not_scheduled');
  });

  it('treats an unknown day as no schedule', () => {
    expect(checkInStatus({ day: 'funday', everyWeeks: 1, lastCheckIn: '2026-11-16', today: '2026-11-28' }).state).toBe('not_scheduled');
    expect(isCheckinDay('funday')).toBe(false);
    expect(isCheckinDay('fri')).toBe(true);
  });
});

describe('checkInRate: check-ins sent against the schedule over the last twelve weeks', () => {
  it('counts the weeks with a check-in, not the check-ins, so two in one week count once', () => {
    expect(checkInRate({ everyWeeks: 1, checkInDates: ['2026-11-16', '2026-11-18', '2026-11-09'], today: '2026-11-20' })).toEqual({
      submitted: 2,
      expected: 12,
    });
  });

  it('expects fewer check-ins for a longer interval', () => {
    expect(checkInRate({ everyWeeks: 2, checkInDates: ['2026-11-16'], today: '2026-11-20' })).toEqual({ submitted: 1, expected: 6 });
  });

  it('ignores check-ins before the window and after today', () => {
    expect(
      checkInRate({ everyWeeks: 1, checkInDates: ['2026-08-01', '2026-11-30'], today: '2026-11-20' }),
    ).toEqual({ submitted: 0, expected: 12 });
  });

  it('has no rate without a schedule', () => {
    expect(checkInRate({ everyWeeks: null, checkInDates: ['2026-11-16'], today: '2026-11-20' })).toBeNull();
  });
});

describe('latestDate', () => {
  it('returns the latest date, or null when there are none', () => {
    expect(latestDate(['2026-11-01', '2026-11-16', '2026-10-30'])).toBe('2026-11-16');
    expect(latestDate([])).toBeNull();
  });
});
