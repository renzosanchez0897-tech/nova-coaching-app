import { weightChange } from '@/lib/checkin';
import type { WeightUnit } from '@/lib/constants';

// One weekly check-in, as the compare view reads it.
export type CompareWeek = { weekStart: string; weight: number; unit: WeightUnit; energy: number; notes: string | null };

export type CompareRow = { label: string; earlier: string; later: string; difference: string };

// What the compare table shows. From is the earlier week and to is the later one, so the difference is change over time.
export type CompareView = { from: string | null; to: string | null; rows: CompareRow[] | null; message: string | null };

function signed(value: number): string {
  return `${value > 0 ? '+' : ''}${value}`;
}

// Two weeks side by side. The difference is the later week minus the earlier one. Weight is shown in the later week's unit.
export function compareCheckIns(earlier: CompareWeek, later: CompareWeek): CompareRow[] {
  const change = weightChange({ weight: later.weight, unit: later.unit }, { weight: earlier.weight, unit: earlier.unit });
  return [
    {
      label: 'Weight',
      earlier: `${earlier.weight} ${earlier.unit}`,
      later: `${later.weight} ${later.unit}`,
      difference: change === null ? '-' : `${signed(change)} ${later.unit}`,
    },
    {
      label: 'Energy',
      earlier: `${earlier.energy} / 5`,
      later: `${later.energy} / 5`,
      difference: signed(later.energy - earlier.energy),
    },
    { label: 'Notes', earlier: earlier.notes ?? '-', later: later.notes ?? '-', difference: '-' },
  ];
}

// Reads the two weeks from the address. A week that is not on the client's list is ignored, and the two newest weeks are used
// in its place. The earlier week always comes first, whichever order the address gives.
export function buildCompareView(weeks: CompareWeek[], fromParam: string | undefined, toParam: string | undefined): CompareView {
  if (weeks.length < 2) {
    return {
      from: null,
      to: null,
      rows: null,
      message: `Two check-ins are needed to compare. This client has ${weeks.length} so far.`,
    };
  }

  const newestFirst = [...weeks].sort((a, b) => (a.weekStart < b.weekStart ? 1 : a.weekStart > b.weekStart ? -1 : 0));
  const known = new Map(newestFirst.map((week) => [week.weekStart, week]));
  const newest = newestFirst[0].weekStart;
  const previous = newestFirst[1].weekStart;
  const toWeek = toParam !== undefined && known.has(toParam) ? toParam : newest;
  const fromWeek = fromParam !== undefined && known.has(fromParam) ? fromParam : previous;

  if (fromWeek === toWeek) {
    return { from: fromWeek, to: toWeek, rows: null, message: 'Pick two different weeks to compare.' };
  }

  const earlier = fromWeek < toWeek ? fromWeek : toWeek;
  const later = fromWeek < toWeek ? toWeek : fromWeek;
  const earlierWeek = known.get(earlier);
  const laterWeek = known.get(later);
  if (!earlierWeek || !laterWeek) {
    return { from: null, to: null, rows: null, message: 'Those weeks could not be found.' };
  }
  return { from: earlier, to: later, rows: compareCheckIns(earlierWeek, laterWeek), message: null };
}
