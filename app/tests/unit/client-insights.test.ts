import { describe, expect, it } from 'vitest';
import {
  complianceBars,
  compliancePercent,
  needsCoach,
  rosterInsights,
  summaryLine,
  weightChangeKg,
  type InsightClient,
  type RosterInsights,
} from '@/lib/clients/insights';

function client(overrides: Partial<InsightClient> & { id: string }): InsightClient {
  return {
    name: overrides.id,
    status: 'active',
    checkInState: 'on_time',
    compliance: null,
    weightChangeKg: null,
    ...overrides,
  };
}

function insightsOf(overrides: Partial<RosterInsights> = {}): RosterInsights {
  return {
    clients: 1,
    active: 1,
    needsYou: 0,
    overdue: 0,
    averageCompliance: null,
    complianceClients: 0,
    averageWeightChangeKg: null,
    weightClients: 0,
    ...overrides,
  };
}

describe('compliancePercent', () => {
  it('is the share of scheduled check-ins that were sent, as a whole percent', () => {
    expect(compliancePercent({ submitted: 3, expected: 12 })).toBe(25);
    expect(compliancePercent({ submitted: 2, expected: 3 })).toBe(67);
  });

  it('is capped at 100 when more weeks were sent than the schedule asks for', () => {
    expect(compliancePercent({ submitted: 12, expected: 6 })).toBe(100);
  });

  it('is null without a schedule', () => {
    expect(compliancePercent(null)).toBeNull();
    expect(compliancePercent({ submitted: 0, expected: 0 })).toBeNull();
  });
});

describe('needsCoach', () => {
  it('is true only for a check-in that is overdue or due today', () => {
    expect(needsCoach('overdue')).toBe(true);
    expect(needsCoach('due')).toBe(true);
    expect(needsCoach('on_time')).toBe(false);
    expect(needsCoach('no_check_in')).toBe(false);
    expect(needsCoach('not_scheduled')).toBe(false);
  });
});

describe('weightChangeKg', () => {
  it('is the latest weigh-in minus the first, whatever order they arrive in', () => {
    expect(
      weightChangeKg([
        { measuredOn: '2026-11-30', kg: 84.2 },
        { measuredOn: '2026-11-02', kg: 85 },
      ]),
    ).toBe(-0.8);
  });

  it('rounds to one decimal', () => {
    expect(
      weightChangeKg([
        { measuredOn: '2026-01-01', kg: 80 },
        { measuredOn: '2026-02-01', kg: 81.04 },
      ]),
    ).toBe(1);
  });

  it('is null with fewer than two weigh-ins', () => {
    expect(weightChangeKg([])).toBeNull();
    expect(weightChangeKg([{ measuredOn: '2026-11-02', kg: 80 }])).toBeNull();
  });
});

describe('rosterInsights', () => {
  const roster = [
    client({ id: 'ana', status: 'active', checkInState: 'overdue', compliance: { submitted: 3, expected: 12 }, weightChangeKg: -2 }),
    client({ id: 'ben', status: 'active', checkInState: 'due', compliance: { submitted: 12, expected: 12 }, weightChangeKg: 1 }),
    client({ id: 'cam', status: 'invited', checkInState: 'no_check_in' }),
    client({ id: 'dee', status: 'active', checkInState: 'on_time', compliance: { submitted: 1, expected: 2 } }),
  ];

  it('counts the active clients, the ones needing the coach, and the overdue check-ins', () => {
    const insights = rosterInsights(roster);
    expect(insights.clients).toBe(4);
    expect(insights.active).toBe(3);
    expect(insights.needsYou).toBe(2);
    expect(insights.overdue).toBe(1);
  });

  it('averages compliance over the clients with a schedule only', () => {
    // Ana 25%, Ben 100%, Dee 50%: the mean is 58.3, shown as 58.
    const insights = rosterInsights(roster);
    expect(insights.averageCompliance).toBe(58);
    expect(insights.complianceClients).toBe(3);
  });

  it('averages the weight change over the clients with two weigh-ins', () => {
    const insights = rosterInsights(roster);
    expect(insights.averageWeightChangeKg).toBe(-0.5);
    expect(insights.weightClients).toBe(2);
  });

  it('leaves the averages null when no client has the data', () => {
    const insights = rosterInsights([client({ id: 'solo' })]);
    expect(insights.averageCompliance).toBeNull();
    expect(insights.averageWeightChangeKg).toBeNull();
    expect(insights.complianceClients).toBe(0);
    expect(insights.weightClients).toBe(0);
  });

  it('is all zeros and nulls for an empty roster', () => {
    expect(rosterInsights([])).toEqual(insightsOf({ clients: 0, active: 0 }));
  });
});

describe('complianceBars', () => {
  it('lists the scheduled clients, most compliant first, then by name', () => {
    const bars = complianceBars([
      client({ id: 'zoe', name: 'Zoe', compliance: { submitted: 6, expected: 12 } }),
      client({ id: 'amy', name: 'Amy', compliance: { submitted: 12, expected: 12 } }),
      client({ id: 'bob', name: 'Bob', compliance: { submitted: 6, expected: 12 } }),
      client({ id: 'nil', name: 'Nil', compliance: null }),
    ]);
    expect(bars.map((bar) => bar.name)).toEqual(['Amy', 'Bob', 'Zoe']);
    expect(bars[0]).toMatchObject({ id: 'amy', percent: 100, submitted: 12, expected: 12 });
  });

  it('carries the check-in state, so an overdue bar can be marked', () => {
    const [bar] = complianceBars([client({ id: 'ana', checkInState: 'overdue', compliance: { submitted: 1, expected: 4 } })]);
    expect(bar.state).toBe('overdue');
  });
});

describe('summaryLine', () => {
  it('reads the counts in plain words', () => {
    expect(summaryLine(insightsOf({ active: 1, needsYou: 1 }))).toBe('1 active · 1 needs you this week.');
    expect(summaryLine(insightsOf({ active: 3, needsYou: 0 }))).toBe('3 active · 0 need you this week.');
  });
});
