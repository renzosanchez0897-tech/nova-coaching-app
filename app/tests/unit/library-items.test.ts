import { describe, expect, it } from 'vitest';
import { validateDose, validateEndDate, validateName, validateOptional, validateSchedule } from '@/lib/library-items';

describe('validateName: a name is required, up to 80 characters', () => {
  it('trims the name and accepts it', () => {
    expect(validateName('  Vitamin D  ')).toEqual({ ok: true, value: 'Vitamin D' });
  });

  it('refuses a blank name and a name of spaces only', () => {
    expect(validateName('')).toEqual({ ok: false, error: 'Enter a name.' });
    expect(validateName('   ').ok).toBe(false);
  });

  it('accepts 80 characters and refuses 81', () => {
    expect(validateName('a'.repeat(80)).ok).toBe(true);
    expect(validateName('a'.repeat(81))).toEqual({ ok: false, error: 'Use 80 characters or fewer.' });
  });

  it('counts a character with an accent as one character', () => {
    expect(validateName('é'.repeat(80)).ok).toBe(true);
  });
});

describe('validateDose: a dose is required, up to 80 characters', () => {
  it('accepts a dose in any form, trimmed', () => {
    expect(validateDose(' 2000 IU ')).toEqual({ ok: true, value: '2000 IU' });
    expect(validateDose('one scoop').ok).toBe(true);
  });

  it('refuses a blank dose', () => {
    expect(validateDose('')).toEqual({ ok: false, error: 'Enter a dose.' });
    expect(validateDose('  ').ok).toBe(false);
  });

  it('accepts 80 characters and refuses 81', () => {
    expect(validateDose('1'.repeat(80)).ok).toBe(true);
    expect(validateDose('1'.repeat(81)).ok).toBe(false);
  });
});

describe('validateOptional: blank is null, and the limit applies to the text', () => {
  it('turns blank into null, and keeps the trimmed text otherwise', () => {
    expect(validateOptional('   ', 80, 'Timing')).toEqual({ ok: true, value: null });
    expect(validateOptional(' with breakfast ', 80, 'Timing')).toEqual({ ok: true, value: 'with breakfast' });
  });

  it('refuses text over the limit, and names the field in the message', () => {
    expect(validateOptional('a'.repeat(501), 500, 'Notes')).toEqual({ ok: false, error: 'Notes must be 500 characters or fewer.' });
    expect(validateOptional('a'.repeat(500), 500, 'Notes').ok).toBe(true);
  });
});

describe('validateSchedule: a start date, and an optional end date that is not before it', () => {
  it('leaves the end open when it is blank', () => {
    expect(validateSchedule('2026-11-10', '')).toEqual({ ok: true, value: { startsOn: '2026-11-10', endsOn: null } });
  });

  it('accepts an end on the start day, and a later end', () => {
    expect(validateSchedule('2026-11-10', '2026-11-10').ok).toBe(true);
    expect(validateSchedule('2026-11-10', '2026-12-01')).toEqual({
      ok: true,
      value: { startsOn: '2026-11-10', endsOn: '2026-12-01' },
    });
  });

  it('refuses an end before the start', () => {
    expect(validateSchedule('2026-11-10', '2026-11-09')).toEqual({
      ok: false,
      error: 'The end date cannot be before the start date.',
    });
  });

  it('refuses a missing or impossible start date, and an impossible end date', () => {
    expect(validateSchedule('', '').ok).toBe(false);
    expect(validateSchedule('2026-02-30', '').ok).toBe(false);
    expect(validateSchedule('2026-11-10', 'soon').ok).toBe(false);
  });
});

describe('validateEndDate: the end date of a running assignment is on or after its start', () => {
  it('accepts an end on the start day and a later end', () => {
    expect(validateEndDate('2026-11-10', '2026-11-10')).toEqual({ ok: true, value: '2026-11-10' });
    expect(validateEndDate('2026-11-10', '2026-12-01').ok).toBe(true);
  });

  it('refuses an end before the start, a blank end, and an impossible date', () => {
    expect(validateEndDate('2026-11-10', '2026-11-09')).toEqual({ ok: false, error: 'The end date cannot be before the start date.' });
    expect(validateEndDate('2026-11-10', '').ok).toBe(false);
    expect(validateEndDate('2026-11-10', '2026-02-30').ok).toBe(false);
  });
});
