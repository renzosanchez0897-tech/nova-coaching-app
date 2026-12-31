import { describe, expect, it } from 'vitest';
import { validateDailyLog, weightToKg, type DailyLogInput } from '@/lib/daily-log';

const blank: DailyLogInput = { weight: '', weightUnit: 'kg', sleep: '', energy: '', mood: '', notes: '' };

describe('weightToKg', () => {
  it('keeps kilograms and converts pounds', () => {
    expect(weightToKg(80, 'kg')).toBe(80);
    expect(weightToKg(176.4, 'lb')).toBe(80.01);
  });
});

describe('validateDailyLog', () => {
  it('accepts a blank day, and saves every field as no value', () => {
    const result = validateDailyLog(blank);
    expect(result).toEqual({ ok: true, value: { weightKg: null, sleepHours: null, energy: null, mood: null, notes: null } });
  });

  it('stores the weight in kg whatever unit the client types', () => {
    const result = validateDailyLog({ ...blank, weight: '176.4', weightUnit: 'lb' });
    expect(result).toMatchObject({ ok: true, value: { weightKg: 80.01 } });
  });

  it('refuses a weight outside the range for the client’s unit', () => {
    expect(validateDailyLog({ ...blank, weight: '19', weightUnit: 'kg' })).toMatchObject({ ok: false, errors: { weight: expect.any(String) } });
    expect(validateDailyLog({ ...blank, weight: '1200', weightUnit: 'lb' })).toMatchObject({ ok: false, errors: { weight: expect.any(String) } });
  });

  it('refuses sleep over 24 hours and energy or mood outside 1 to 10', () => {
    const result = validateDailyLog({ ...blank, sleep: '25', energy: '11', mood: '0' });
    expect(result).toMatchObject({ ok: false, errors: { sleep: expect.any(String), energy: expect.any(String), mood: expect.any(String) } });
  });

  it('accepts sleep with one decimal and keeps the note trimmed', () => {
    expect(validateDailyLog({ ...blank, sleep: '7.5', energy: '7', mood: '6', notes: '  Good day  ' })).toEqual({
      ok: true,
      value: { weightKg: null, sleepHours: 7.5, energy: 7, mood: 6, notes: 'Good day' },
    });
  });

  it('refuses a note over 1000 characters', () => {
    expect(validateDailyLog({ ...blank, notes: 'x'.repeat(1001) })).toMatchObject({ ok: false, errors: { notes: expect.any(String) } });
  });
});
