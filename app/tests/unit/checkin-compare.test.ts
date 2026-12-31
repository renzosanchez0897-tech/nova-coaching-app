import { describe, expect, it } from 'vitest';
import { buildCompareView, compareCheckIns, type CompareWeek } from '@/lib/checkin-compare';

function week(weekStart: string, weight: number, energy: number, notes: string | null = null): CompareWeek {
  return { weekStart, weight, unit: 'kg', energy, notes };
}

const weeks = [week('2026-11-23', 81, 3), week('2026-11-30', 80, 4), week('2026-12-07', 78.5, 4, 'Felt good')];

describe('compareCheckIns', () => {
  it('shows the weight change, the energy change and the notes', () => {
    const rows = compareCheckIns(week('2026-11-30', 80, 3), week('2026-12-07', 78.5, 4, 'Felt good'));
    expect(rows).toEqual([
      { label: 'Weight', earlier: '80 kg', later: '78.5 kg', difference: '-1.5 kg' },
      { label: 'Energy', earlier: '3 / 5', later: '4 / 5', difference: '+1' },
      { label: 'Notes', earlier: '-', later: 'Felt good', difference: '-' },
    ]);
  });

  it('shows no change as zero', () => {
    const rows = compareCheckIns(week('2026-11-30', 80, 4), week('2026-12-07', 80, 4));
    expect(rows[1].difference).toBe('0');
  });
});

describe('buildCompareView', () => {
  it('compares the two newest weeks when the address names none', () => {
    const view = buildCompareView(weeks, undefined, undefined);
    expect(view.from).toBe('2026-11-30');
    expect(view.to).toBe('2026-12-07');
    expect(view.rows).not.toBeNull();
    expect(view.message).toBeNull();
  });

  it('puts the earlier week first, whichever order the address gives', () => {
    const view = buildCompareView(weeks, '2026-12-07', '2026-11-23');
    expect(view.from).toBe('2026-11-23');
    expect(view.to).toBe('2026-12-07');
    expect(view.rows?.[0].difference).toBe('-2.5 kg');
  });

  it('ignores a week that is not on the client’s list', () => {
    const view = buildCompareView(weeks, '2020-01-06', '2026-11-23');
    expect(view.from).toBe('2026-11-23');
    expect(view.to).toBe('2026-11-30');
  });

  it('asks for two different weeks when the same one is picked twice', () => {
    const view = buildCompareView(weeks, '2026-11-30', '2026-11-30');
    expect(view.rows).toBeNull();
    expect(view.message).toBe('Pick two different weeks to compare.');
  });

  it('says what is missing when there are fewer than two check-ins', () => {
    const view = buildCompareView([week('2026-12-07', 80, 4)], undefined, undefined);
    expect(view.rows).toBeNull();
    expect(view.message).toBe('Two check-ins are needed to compare. This client has 1 so far.');
  });
});
