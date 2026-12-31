import { addDays } from './dates';

// Streaks, worked out from the logs on each view. Nothing is stored. A period is one day, or one week (Monday to Sunday).
//
// Each period is 'counted' (it extends the run), 'broken' (it ends the run) or 'neutral' (it is skipped and does not
// change the run). The caller decides the state. The current period is neutral while it is not done yet, so an open
// day or week never looks like a broken streak. A week with nothing assigned is neutral, so rest never breaks it.

export type PeriodState = 'counted' | 'broken' | 'neutral';
export type RunResult = { current: number; best: number };

// Walks the periods from the oldest to the current one. `current` is the run that ends at the last counted period,
// and `best` is the longest run in the walk.
export function runs(oldest: string, current: string, step: 1 | 7, stateOf: (period: string) => PeriodState): RunResult {
  let run = 0;
  let best = 0;
  for (let period = oldest; period <= current; period = addDays(period, step)) {
    const state = stateOf(period);
    if (state === 'counted') {
      run += 1;
      best = Math.max(best, run);
    } else if (state === 'broken') {
      run = 0;
    }
  }
  return { current: run, best };
}

// The counts at which a streak is celebrated: days in a row, and weeks in a row.
export const DAY_MILESTONES: readonly number[] = [7, 14, 30, 60, 100];
export const WEEK_MILESTONES: readonly number[] = [4, 8, 12, 26, 52];

export function isMilestone(count: number, milestones: readonly number[]): boolean {
  return milestones.includes(count);
}

// The words for a streak of n periods. A run that began again after a break reads as a new start.
export function dayStreakText(days: number): string {
  return `${days} days in a row`;
}

export function weekStreakText(weeks: number): string {
  return `${weeks} ${weeks === 1 ? 'week' : 'weeks'} in a row`;
}
