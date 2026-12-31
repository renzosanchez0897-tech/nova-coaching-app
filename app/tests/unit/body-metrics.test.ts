import { describe, expect, it } from 'vitest';
import { chartPoints, weightSeries, type WeightEntry } from '@/lib/body-metrics';

describe('weightSeries', () => {
  it('shows stored kilograms as they are when the client uses kg', () => {
    expect(weightSeries([{ measured_on: '2026-01-05', canonical_value: 80.4 }], 'kg')).toEqual([
      { measuredOn: '2026-01-05', value: 80.4 },
    ]);
  });

  it('converts stored kilograms to pounds when the client uses lb, rounded to one decimal', () => {
    // 100 kg is 220.46 lb, shown as 220.5. 80 kg is 176.37 lb, shown as 176.4.
    expect(weightSeries([{ measured_on: '2026-01-05', canonical_value: 100 }], 'lb')[0].value).toBe(220.5);
    expect(weightSeries([{ measured_on: '2026-01-06', canonical_value: 80 }], 'lb')[0].value).toBe(176.4);
  });

  it('reads numeric text from the database the same way as a number', () => {
    expect(weightSeries([{ measured_on: '2026-01-06', canonical_value: '80.00' }], 'lb')[0].value).toBe(176.4);
  });

  it('puts measurements oldest first, whatever order they arrive in', () => {
    const series = weightSeries(
      [
        { measured_on: '2026-03-02', canonical_value: 79 },
        { measured_on: '2026-01-05', canonical_value: 82 },
        { measured_on: '2026-02-09', canonical_value: 80.5 },
      ],
      'kg',
    );
    expect(series.map((entry) => entry.measuredOn)).toEqual(['2026-01-05', '2026-02-09', '2026-03-02']);
  });

  it('is empty when there are no measurements', () => {
    expect(weightSeries([], 'lb')).toEqual([]);
  });
});

describe('chartPoints', () => {
  const width = 100;
  const height = 100;
  const padding = 10;

  it('is empty when there is nothing to draw', () => {
    expect(chartPoints([], width, height, padding)).toEqual([]);
  });

  it('puts the earliest measurement at the left edge and the latest at the right, higher values higher up', () => {
    const series: WeightEntry[] = [
      { measuredOn: '2026-01-01', value: 80 },
      { measuredOn: '2026-01-11', value: 70 },
    ];
    expect(chartPoints(series, width, height, padding)).toEqual([
      { x: 10, y: 10 },
      { x: 90, y: 90 },
    ]);
  });

  it('spaces points by the date between them, not by their position in the list', () => {
    const series: WeightEntry[] = [
      { measuredOn: '2026-01-01', value: 80 },
      { measuredOn: '2026-01-02', value: 80 },
      { measuredOn: '2026-01-11', value: 80 },
    ];
    // One day in ten is 8 units of the 80-unit span, so the middle point sits at 18.
    expect(chartPoints(series, width, height, padding).map((point) => point.x)).toEqual([10, 18, 90]);
  });

  it('centres a flat series vertically', () => {
    const series: WeightEntry[] = [
      { measuredOn: '2026-01-01', value: 75 },
      { measuredOn: '2026-01-08', value: 75 },
    ];
    expect(chartPoints(series, width, height, padding).map((point) => point.y)).toEqual([50, 50]);
  });

  it('centres a single measurement', () => {
    expect(chartPoints([{ measuredOn: '2026-01-01', value: 75 }], width, height, padding)).toEqual([{ x: 50, y: 50 }]);
  });
});
