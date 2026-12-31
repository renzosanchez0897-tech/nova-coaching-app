import { describe, expect, it } from 'vitest';
import { labFlag, parseLabForm } from '@/lib/labs';

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

const VALID = {
  marker: 'Ferritin',
  value: '85',
  unit: 'ug/L',
  reference_low: '30',
  reference_high: '300',
  taken_on: '2026-11-01',
};

describe('the lab flag', () => {
  it('marks a value below, above or inside its range, and counts an edge as inside', () => {
    expect(labFlag(20, 30, 300)).toBe('low');
    expect(labFlag(400, 30, 300)).toBe('high');
    expect(labFlag(30, 30, 300)).toBe('within');
    expect(labFlag(300, 30, 300)).toBe('within');
  });

  it('works with one end only, and says so when there is no range', () => {
    expect(labFlag(5, 10, null)).toBe('low');
    expect(labFlag(5, null, 10)).toBe('within');
    expect(labFlag(5, null, null)).toBe('no_range');
  });
});

describe('reading the lab form', () => {
  it('reads a complete result', () => {
    const parsed = parseLabForm(form(VALID));
    expect(parsed).toEqual({
      ok: true,
      input: { marker: 'Ferritin', value: 85, unit: 'ug/L', referenceLow: 30, referenceHigh: 300, takenOn: '2026-11-01' },
    });
  });

  it('accepts an empty reference range', () => {
    const parsed = parseLabForm(form({ ...VALID, reference_low: '', reference_high: '' }));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.input.referenceLow).toBeNull();
      expect(parsed.input.referenceHigh).toBeNull();
    }
  });

  it('refuses a missing marker, a value that is not a number, and a reversed range', () => {
    const parsed = parseLabForm(form({ ...VALID, marker: '', value: 'high', reference_low: '400', reference_high: '300' }));
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.fieldErrors.marker).toBeDefined();
      expect(parsed.fieldErrors.value).toBeDefined();
      expect(parsed.fieldErrors.reference_high).toBeDefined();
    }
  });

  it('refuses a date that is not a real day', () => {
    const parsed = parseLabForm(form({ ...VALID, taken_on: '2026-13-40' }));
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.fieldErrors.taken_on).toBeDefined();
  });
});

