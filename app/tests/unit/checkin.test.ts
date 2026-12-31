import { describe, expect, it } from 'vitest';
import { convertWeight, isValidEnergy, validateCheckIn, weightChange } from '@/lib/checkin';

const base = { weight: '72.5', unit: 'kg' as const, energy: '3', notes: '' };

describe('energy range (1 to 5)', () => {
  it('accepts whole numbers from 1 to 5', () => {
    for (const energy of [1, 2, 3, 4, 5]) expect(isValidEnergy(energy)).toBe(true);
  });

  it('rejects 0, 6, decimals and NaN', () => {
    for (const energy of [0, 6, 2.5, -1, NaN]) expect(isValidEnergy(energy)).toBe(false);
  });

  it('rejects energy text outside 1 to 5 in the form validation', () => {
    expect(validateCheckIn({ ...base, energy: '0' })).toMatchObject({ ok: false, errors: { energy: expect.any(String) } });
    expect(validateCheckIn({ ...base, energy: '6' })).toMatchObject({ ok: false, errors: { energy: expect.any(String) } });
    expect(validateCheckIn({ ...base, energy: '2.5' })).toMatchObject({ ok: false, errors: { energy: expect.any(String) } });
    expect(validateCheckIn({ ...base, energy: '' })).toMatchObject({ ok: false, errors: { energy: expect.any(String) } });
  });
});

describe('validateCheckIn', () => {
  it('accepts a valid check-in and trims notes', () => {
    expect(validateCheckIn({ ...base, notes: '  Slept well  ' })).toEqual({
      ok: true,
      value: { weight: 72.5, energy: 3, notes: 'Slept well' },
    });
  });

  it('stores empty notes as null', () => {
    expect(validateCheckIn({ ...base, notes: '   ' })).toMatchObject({ ok: true, value: { notes: null } });
  });

  it('enforces the kg range of 20 to 500', () => {
    expect(validateCheckIn({ ...base, weight: '20' }).ok).toBe(true);
    expect(validateCheckIn({ ...base, weight: '500' }).ok).toBe(true);
    expect(validateCheckIn({ ...base, weight: '19.9' }).ok).toBe(false);
    expect(validateCheckIn({ ...base, weight: '500.1' }).ok).toBe(false);
  });

  it('enforces the lb range of 45 to 1100', () => {
    expect(validateCheckIn({ ...base, unit: 'lb', weight: '45' }).ok).toBe(true);
    expect(validateCheckIn({ ...base, unit: 'lb', weight: '1100' }).ok).toBe(true);
    expect(validateCheckIn({ ...base, unit: 'lb', weight: '44.9' }).ok).toBe(false);
    expect(validateCheckIn({ ...base, unit: 'lb', weight: '1100.1' }).ok).toBe(false);
  });

  it('allows one decimal place only', () => {
    expect(validateCheckIn({ ...base, weight: '72' }).ok).toBe(true);
    expect(validateCheckIn({ ...base, weight: '72.5' }).ok).toBe(true);
    expect(validateCheckIn({ ...base, weight: '72.55' }).ok).toBe(false);
    expect(validateCheckIn({ ...base, weight: 'abc' }).ok).toBe(false);
  });

  it('caps notes at 1000 characters', () => {
    expect(validateCheckIn({ ...base, notes: 'a'.repeat(1000) }).ok).toBe(true);
    expect(validateCheckIn({ ...base, notes: 'a'.repeat(1001) }).ok).toBe(false);
  });
});

describe('weight change', () => {
  it('is null for the first check-in', () => {
    expect(weightChange({ weight: 80, unit: 'kg' }, null)).toBeNull();
  });

  it('subtracts the previous week in the same unit', () => {
    expect(weightChange({ weight: 79.4, unit: 'kg' }, { weight: 80, unit: 'kg' })).toBe(-0.6);
  });

  it('converts when the account unit changed between weeks', () => {
    expect(convertWeight(100, 'kg', 'lb')).toBe(220.5);
    expect(convertWeight(220, 'lb', 'kg')).toBe(99.8);
    expect(weightChange({ weight: 220.5, unit: 'lb' }, { weight: 100, unit: 'kg' })).toBe(0);
  });
});
