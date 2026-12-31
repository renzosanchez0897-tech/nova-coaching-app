import type { CheckInState } from './schedule';

// The numbers on the Clients list. Every input is a value the app already keeps: the check-in schedule and check-in weeks,
// the client's status, and the weights on the weekly check-ins. Pure, so the list and the tests give the same answer.

// A client as the insights read them. compliance is null when the client has no check-in schedule.
export type InsightClient = {
  id: string;
  name: string;
  status: string;
  checkInState: CheckInState;
  compliance: { submitted: number; expected: number } | null;
  weightChangeKg: number | null;
};

export type RosterInsights = {
  clients: number;
  active: number;
  needsYou: number;
  overdue: number;
  // Average of each scheduled client's check-in compliance, as a whole percent. Null when nobody has a schedule.
  averageCompliance: number | null;
  complianceClients: number;
  // Average of each client's weight change since their first weigh-in, in kg, to one decimal. Null when nobody has two.
  averageWeightChangeKg: number | null;
  weightClients: number;
};

export type ComplianceBar = {
  id: string;
  name: string;
  percent: number;
  submitted: number;
  expected: number;
  state: CheckInState;
};

export type WeighIn = { measuredOn: string; kg: number };

// The share of the scheduled check-ins that were sent, as a whole percent, capped at 100. Null when there is no schedule.
export function compliancePercent(compliance: { submitted: number; expected: number } | null): number | null {
  if (compliance === null || compliance.expected < 1) return null;
  return Math.min(100, Math.round((compliance.submitted / compliance.expected) * 100));
}

// A client needs the coach when a check-in is overdue or due today. A client with no check-in yet is not counted here.
export function needsCoach(state: CheckInState): boolean {
  return state === 'overdue' || state === 'due';
}

// The weight change from the first weigh-in to the latest, in kg, to one decimal. Null with fewer than two weigh-ins.
export function weightChangeKg(weighIns: readonly WeighIn[]): number | null {
  if (weighIns.length < 2) return null;
  const ordered = [...weighIns].sort((a, b) => (a.measuredOn < b.measuredOn ? -1 : a.measuredOn > b.measuredOn ? 1 : 0));
  const change = ordered[ordered.length - 1].kg - ordered[0].kg;
  return Math.round(change * 10) / 10;
}

function mean(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function rosterInsights(clients: readonly InsightClient[]): RosterInsights {
  const percents = clients.map((client) => compliancePercent(client.compliance)).filter((value): value is number => value !== null);
  const changes = clients.map((client) => client.weightChangeKg).filter((value): value is number => value !== null);
  const averageCompliance = mean(percents);
  const averageChange = mean(changes);
  return {
    clients: clients.length,
    active: clients.filter((client) => client.status === 'active').length,
    needsYou: clients.filter((client) => needsCoach(client.checkInState)).length,
    overdue: clients.filter((client) => client.checkInState === 'overdue').length,
    averageCompliance: averageCompliance === null ? null : Math.round(averageCompliance),
    complianceClients: percents.length,
    averageWeightChangeKg: averageChange === null ? null : Math.round(averageChange * 10) / 10,
    weightClients: changes.length,
  };
}

// One bar per client with a schedule, the most compliant first, then by name.
export function complianceBars(clients: readonly InsightClient[]): ComplianceBar[] {
  const bars: ComplianceBar[] = [];
  for (const client of clients) {
    const percent = compliancePercent(client.compliance);
    if (client.compliance === null || percent === null) continue;
    bars.push({
      id: client.id,
      name: client.name,
      percent,
      submitted: client.compliance.submitted,
      expected: client.compliance.expected,
      state: client.checkInState,
    });
  }
  return bars.sort((a, b) => b.percent - a.percent || a.name.localeCompare(b.name));
}

// The line above the tiles, in the words the coach reads. Counts only what the tiles count.
export function summaryLine(insights: RosterInsights): string {
  const active = `${insights.active} active`;
  const needs = `${insights.needsYou} ${insights.needsYou === 1 ? 'needs' : 'need'} you this week`;
  return `${active} · ${needs}.`;
}
