import { convertWeight } from './checkin';
import type { WeightUnit } from './constants';

// body_metrics keeps weight in kg (canonical_value). The pages show it in the client's own unit.
export type WeightMetricRow = { measured_on: string; canonical_value: number | string };

export type WeightEntry = { measuredOn: string; value: number };

export type ChartPoint = { x: number; y: number };

const MS_PER_DAY = 86_400_000;

function compareIsoDates(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

// Oldest first, in the unit asked for. Pounds are converted from kg and rounded to one decimal, as check-ins are.
export function weightSeries(rows: WeightMetricRow[], unit: WeightUnit): WeightEntry[] {
  return rows
    .map((row) => ({ measuredOn: row.measured_on, value: convertWeight(Number(row.canonical_value), 'kg', unit) }))
    .sort((a, b) => compareIsoDates(a.measuredOn, b.measuredOn));
}

// Positions for a simple line chart. x follows the measurement date and y follows the value, so higher values are
// drawn higher. A single measurement, or a flat series, sits in the middle of its axis.
export function chartPoints(series: WeightEntry[], width: number, height: number, padding: number): ChartPoint[] {
  if (series.length === 0) return [];
  const days = series.map((entry) => Date.parse(`${entry.measuredOn}T00:00:00Z`) / MS_PER_DAY);
  const values = series.map((entry) => entry.value);
  const minDay = Math.min(...days);
  const maxDay = Math.max(...days);
  const minValue = Math.min(...values);
  const maxValue = Math.max(...values);
  const innerWidth = width - 2 * padding;
  const innerHeight = height - 2 * padding;

  return series.map((_, index) => {
    const x = maxDay === minDay ? width / 2 : padding + ((days[index] - minDay) / (maxDay - minDay)) * innerWidth;
    const y =
      maxValue === minValue ? height / 2 : padding + ((maxValue - values[index]) / (maxValue - minValue)) * innerHeight;
    return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
  });
}
