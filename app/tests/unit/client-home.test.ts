import { describe, expect, it } from 'vitest';
import {
  cadenceLabel,
  checkInSchedule,
  checkInStreakWeeks,
  consistencyPercent,
  homeDateLabel,
  lastSevenDays,
  monthCheckIns,
  monthDayLabel,
  nextCheckIn,
  weekdayInitial,
  weightIn,
} from '@/lib/client-home';

// 2026-12-10 is a Thursday; its week starts on Monday 2026-12-07.
const TODAY = '2026-12-10';

describe('Home labels', () => {
  it('prints the hero date and the short ring date', () => {
    expect(homeDateLabel(TODAY)).toBe('Thursday, December 10');
    expect(monthDayLabel('2026-12-16')).toBe('Dec 16');
  });

  it('lists the seven days that end today, with their initials', () => {
    const days = lastSevenDays(TODAY);
    expect(days[0]).toBe('2026-12-04');
    expect(days[6]).toBe(TODAY);
    expect(days.map(weekdayInitial).join('')).toBe('FSSMTWT');
  });

  it('names the cadence', () => {
    expect(cadenceLabel(1)).toBe('Weekly');
    expect(cadenceLabel(2)).toBe('Bi-Weekly');
    expect(cadenceLabel(4)).toBe('Every 4 Weeks');
  });
});

describe('checkInSchedule', () => {
  it('needs both a weekday and 1 to 4 weeks', () => {
    expect(checkInSchedule(null, 2)).toBeNull();
    expect(checkInSchedule('wed', null)).toBeNull();
    expect(checkInSchedule('wed', 5)).toBeNull();
    expect(checkInSchedule('wed', 2)).toEqual({ day: 'wed', everyWeeks: 2, startOn: null });
    expect(checkInSchedule('wed', 2, '2026-12-01')).toEqual({ day: 'wed', everyWeeks: 2, startOn: '2026-12-01' });
  });
});

describe('nextCheckIn', () => {
  const schedule = { day: 'wed' as const, everyWeeks: 2 };

  it('is due on this week’s check-in day when there has been none', () => {
    expect(nextCheckIn(schedule, TODAY, null)).toEqual({ dueOn: '2026-12-09', daysLeft: -1, dueNow: true, ringPercent: 100 });
  });

  it('is two weeks after the week of the last check-in, and the ring fills as it gets closer', () => {
    expect(nextCheckIn(schedule, TODAY, '2026-12-02')).toEqual({ dueOn: '2026-12-16', daysLeft: 6, dueNow: false, ringPercent: 57 });
  });
});

describe('checkInStreakWeeks', () => {
  it('counts weekly check-ins in a row', () => {
    expect(checkInStreakWeeks(['2026-11-23', '2026-11-30', '2026-12-07'], 1, TODAY)).toBe(3);
  });

  it('starts again after a missed week', () => {
    expect(checkInStreakWeeks(['2026-11-09', '2026-11-30', '2026-12-07'], 1, TODAY)).toBe(2);
  });

  it('is zero once a whole due week has gone by', () => {
    expect(checkInStreakWeeks(['2026-10-05'], 1, TODAY)).toBe(0);
    expect(checkInStreakWeeks([], 1, TODAY)).toBe(0);
  });

  it('counts a bi-weekly run in weeks', () => {
    expect(checkInStreakWeeks(['2026-11-25', '2026-12-09'], 2, TODAY)).toBe(4);
  });
});

describe('monthCheckIns', () => {
  it('lists the month’s due days, which are done, and what is left', () => {
    expect(
      monthCheckIns({ schedule: { day: 'wed', everyWeeks: 2 }, today: TODAY, checkInDates: ['2026-12-02'], anchorDue: '2026-12-16' }),
    ).toEqual({
      sent: 1,
      due: [
        { date: '2026-12-02', done: true },
        { date: '2026-12-16', done: false },
        { date: '2026-12-30', done: false },
      ],
      remaining: 2,
      nextDue: '2026-12-16',
    });
  });
});

describe('consistencyPercent and weightIn', () => {
  it('is empty when nothing was due', () => {
    expect(consistencyPercent(0, 0)).toBeNull();
    expect(consistencyPercent(1, 4)).toBe(25);
  });

  it('converts the stored kg once, for display', () => {
    expect(weightIn(75, 'lb')).toBe(165.3);
    expect(weightIn(75, 'kg')).toBe(75);
    expect(weightIn(null, 'lb')).toBeNull();
  });
});
