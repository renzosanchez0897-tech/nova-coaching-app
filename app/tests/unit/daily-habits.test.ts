import { describe, expect, it } from 'vitest';
import { dailyLogLines, mergeDailyDays, STRIP_DAYS, weekStrip } from '@/lib/daily-habits';

describe('weekStrip', () => {
  it('gives the seven days that end on the selected day, oldest first', () => {
    const days = weekStrip('2026-12-03', new Set());
    expect(days).toHaveLength(STRIP_DAYS);
    expect(days.map((day) => day.iso)).toEqual([
      '2026-11-27',
      '2026-11-28',
      '2026-11-29',
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
    ]);
    expect(days[0]).toMatchObject({ weekday: 'Fri', dayOfMonth: 27 });
    expect(days[6]).toMatchObject({ weekday: 'Thu', dayOfMonth: 3 });
  });

  it('marks the selected day only, and the logged days', () => {
    const days = weekStrip('2026-12-03', new Set(['2026-11-27', '2026-12-03']));
    expect(days.filter((day) => day.selected).map((day) => day.iso)).toEqual(['2026-12-03']);
    expect(days.filter((day) => day.logged).map((day) => day.iso)).toEqual(['2026-11-27', '2026-12-03']);
  });

  it('crosses a month and a year without shifting a day', () => {
    const days = weekStrip('2027-01-02', new Set());
    expect(days[0].iso).toBe('2026-12-27');
    expect(days[6]).toMatchObject({ iso: '2027-01-02', weekday: 'Sat', dayOfMonth: 2 });
  });
});

describe('dailyLogLines', () => {
  it('lists each value that was logged, and leaves out the blank ones', () => {
    const lines = dailyLogLines(
      { log_date: '2026-12-01', weight_kg: '99', sleep_hours: '7.5', energy: 6, mood: null, notes: 'Slept well' },
      'kg',
    );
    expect(lines).toEqual(['Weight: 99 kg', 'Sleep: 7.5 h', 'Energy: 6 of 10', 'Notes: Slept well']);
  });

  it('shows the weight in the client’s unit', () => {
    const lines = dailyLogLines({ log_date: '2026-12-01', weight_kg: 100, sleep_hours: null, energy: null, mood: null, notes: null }, 'lb');
    expect(lines).toEqual(['Weight: 220.5 lb']);
  });

  it('gives no lines for an empty day', () => {
    expect(dailyLogLines({ log_date: '2026-12-01', weight_kg: null, sleep_hours: null, energy: null, mood: null, notes: null }, 'kg')).toEqual([]);
  });
});

describe('mergeDailyDays', () => {
  const entry = (forDate: string, source: string) => ({ forDate, source });

  it('lists the days newest first, with no day twice', () => {
    const merged = mergeDailyDays(
      [entry('2026-12-02', 'form'), entry('2026-11-30', 'form')],
      [entry('2026-12-03', 'log'), entry('2026-12-02', 'log'), entry('2026-11-29', 'log')],
      14,
    );
    expect(merged).toEqual([
      entry('2026-12-03', 'log'),
      entry('2026-12-02', 'form'),
      entry('2026-11-30', 'form'),
      entry('2026-11-29', 'log'),
    ]);
  });

  it('keeps the form answer when a day is in both', () => {
    const merged = mergeDailyDays([entry('2026-12-01', 'form')], [entry('2026-12-01', 'log')], 14);
    expect(merged).toEqual([entry('2026-12-01', 'form')]);
  });

  it('gives at most the limit', () => {
    const fixed = Array.from({ length: 20 }, (_, index) => entry(`2026-11-${String(index + 1).padStart(2, '0')}`, 'log'));
    const merged = mergeDailyDays([], fixed, 14);
    expect(merged).toHaveLength(14);
    expect(merged[0].forDate).toBe('2026-11-20');
  });
});
