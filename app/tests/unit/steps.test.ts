import { describe, expect, it } from 'vitest';
import { formatSteps, goalPercent, stepsLeft, validateSteps, weekDays, weeklyAverage } from '@/lib/steps';

describe('validateSteps', () => {
  it('accepts whole numbers from 0 to 100,000, and trims spaces', () => {
    expect(validateSteps('0')).toEqual({ ok: true, value: 0 });
    expect(validateSteps('6240')).toEqual({ ok: true, value: 6240 });
    expect(validateSteps(' 100000 ')).toEqual({ ok: true, value: 100000 });
  });

  it('refuses a total above 100,000, a negative one, a decimal, and text', () => {
    for (const raw of ['100001', '-5', '12.5', 'abc', '']) {
      expect(validateSteps(raw).ok).toBe(false);
    }
  });
});

describe('steps arithmetic', () => {
  it('gives the share of the goal, capped at 100', () => {
    expect(goalPercent(6240, 10000)).toBe(62);
    expect(goalPercent(12000, 10000)).toBe(100);
    expect(goalPercent(0, 0)).toBe(0);
  });

  it('gives the steps left, never below zero', () => {
    expect(stepsLeft(7900, 10000)).toBe(2100);
    expect(stepsLeft(12000, 10000)).toBe(0);
  });

  it('formats thousands with commas', () => {
    expect(formatSteps(6240)).toBe('6,240');
    expect(formatSteps(10000)).toBe('10,000');
  });
});

describe('weekDays', () => {
  it('gives the seven days from Monday to Sunday of the week that holds the date', () => {
    expect(weekDays('2026-12-03')).toEqual([
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
      '2026-12-06',
    ]);
  });

  it('keeps a Sunday in the week that started the Monday before', () => {
    expect(weekDays('2026-12-06')[0]).toBe('2026-11-30');
  });
});

describe('weeklyAverage', () => {
  it('averages the days that have a total, and leaves out the rest', () => {
    const byDay = new Map([
      ['2026-11-30', 1000],
      ['2026-12-01', 3000],
    ]);
    expect(weeklyAverage(byDay, ['2026-11-30', '2026-12-01', '2026-12-02'])).toBe(2000);
  });

  it('gives null when nothing is logged', () => {
    expect(weeklyAverage(new Map(), ['2026-11-30'])).toBeNull();
  });
});
