import { describe, expect, it } from 'vitest';
import { splitWorkouts } from '@/lib/client-plans';

describe('splitWorkouts', () => {
  const rows = [
    { id: 'a', assigned_on: '2026-11-20' },
    { id: 'b', assigned_on: '2026-11-25' },
    { id: 'c', assigned_on: '2026-11-23' },
    { id: 'd', assigned_on: '2026-11-27' },
  ];

  it('puts today and later first, soonest first', () => {
    const { upcoming } = splitWorkouts(rows, '2026-11-25');
    expect(upcoming.map((row) => row.id)).toEqual(['b', 'd']);
  });

  it('puts earlier days after, most recent first', () => {
    const { recent } = splitWorkouts(rows, '2026-11-25');
    expect(recent.map((row) => row.id)).toEqual(['c', 'a']);
  });

  it('returns nothing for an empty plan', () => {
    expect(splitWorkouts([], '2026-11-25')).toEqual({ upcoming: [], recent: [] });
  });
});
