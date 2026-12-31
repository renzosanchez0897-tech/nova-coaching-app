// Pure helpers for the client's training plan page and the full-screen workout logger. No storage, no clock: the
// callers pass the time in, so the tests can check every rule.

export type WorkoutStatus = 'Not started' | 'In progress' | 'Done';

export function workoutStatus(progress: { total: number; done: number }): WorkoutStatus {
  if (progress.total > 0 && progress.done >= progress.total) return 'Done';
  return progress.done > 0 ? 'In progress' : 'Not started';
}

// "0:05", "12:40", "1:02:03".
export function formatClock(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = String(seconds % 60).padStart(2, '0');
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
}

// A target such as "8" can fill an empty set. A range ("6-8"), "AMRAP" or "to failure" cannot: the client types it.
export function wholeTarget(reps: string): number | null {
  const match = /^\s*(\d{1,3})\s*$/.exec(reps);
  if (!match) return null;
  const value = Number(match[1]);
  return value <= 100 ? value : null;
}

// What a tick on a set saves (section 15, fix 6). Typed values win. An empty reps box takes a plain number target; an
// empty weight box takes last session's weight. When reps are still unknown, the client is asked for them.
export function tickValues(
  typed: { reps: string; weight: string },
  hints: { targetReps: string; lastWeight: number | null },
): { ok: true; reps: string; weight: string } | { ok: false; ask: 'reps' } {
  const target = wholeTarget(hints.targetReps);
  const reps = typed.reps.trim() !== '' ? typed.reps.trim() : target !== null ? String(target) : '';
  if (reps === '') return { ok: false, ask: 'reps' };
  const weight = typed.weight.trim() !== '' ? typed.weight.trim() : hints.lastWeight !== null ? String(hints.lastWeight) : '';
  return { ok: true, reps, weight };
}

// The workout clock. Pausing stores when it paused; resuming adds the paused time to pausedMs.
export type WorkoutClock = { startedAt: number; pausedAt: number | null; pausedMs: number };

export function elapsedSeconds(clock: WorkoutClock, now: number): number {
  const end = clock.pausedAt ?? now;
  return Math.max(0, Math.floor((end - clock.startedAt - clock.pausedMs) / 1000));
}

export function toggleClock(clock: WorkoutClock, now: number): WorkoutClock {
  if (clock.pausedAt === null) return { ...clock, pausedAt: now };
  return { ...clock, pausedAt: null, pausedMs: clock.pausedMs + (now - clock.pausedAt) };
}

// The rest countdown. While paused it keeps the seconds that were left.
export type RestTimer = { endsAt: number; total: number; pausedLeft: number | null };

export function restLeft(rest: RestTimer, now: number): number {
  if (rest.pausedLeft !== null) return rest.pausedLeft;
  return Math.max(0, Math.ceil((rest.endsAt - now) / 1000));
}

export function toggleRest(rest: RestTimer, now: number): RestTimer {
  if (rest.pausedLeft === null) return { ...rest, pausedLeft: restLeft(rest, now) };
  return { ...rest, endsAt: now + rest.pausedLeft * 1000, pausedLeft: null };
}

export function addRest(rest: RestTimer, seconds: number): RestTimer {
  if (rest.pausedLeft !== null) return { ...rest, pausedLeft: rest.pausedLeft + seconds, total: rest.total + seconds };
  return { ...rest, endsAt: rest.endsAt + seconds * 1000, total: rest.total + seconds };
}

export type LoggedSet = { reps: string; weight: string; done: boolean };

// Total volume of the done sets: reps × weight, summed. Sets without a weight add nothing.
export function sessionVolume(sets: LoggedSet[]): number {
  let total = 0;
  for (const set of sets) {
    if (!set.done) continue;
    const reps = Number(set.reps);
    const weight = Number(set.weight);
    if (Number.isFinite(reps) && Number.isFinite(weight) && set.weight.trim() !== '') total += reps * weight;
  }
  return Math.round(total * 10) / 10;
}

export type HistoryRow = { exercise_name: string; assigned_on: string; sets: { set_number: number; reps_done: number | null; weight: number | null; done: boolean }[] };

const key = (name: string) => name.trim().toLowerCase();

// From earlier sessions of the same exercises: last session's weight for each set number, and the heaviest done set.
export function exerciseHistory(rows: HistoryRow[]): Map<string, { lastWeights: Map<number, number>; best: number | null }> {
  const sorted = [...rows].sort((a, b) => b.assigned_on.localeCompare(a.assigned_on));
  const result = new Map<string, { lastWeights: Map<number, number>; best: number | null }>();
  for (const row of sorted) {
    const name = key(row.exercise_name);
    const withWeight = row.sets.filter((set) => set.done && set.weight !== null);
    const entry = result.get(name) ?? { lastWeights: new Map<number, number>(), best: null };
    if (entry.lastWeights.size === 0 && withWeight.length > 0) {
      for (const set of withWeight) entry.lastWeights.set(set.set_number, set.weight as number);
    }
    for (const set of withWeight) {
      if (entry.best === null || (set.weight as number) > entry.best) entry.best = set.weight as number;
    }
    result.set(name, entry);
  }
  return result;
}

// Last session's weight for one set: the same set number, or the last set that had one.
export function lastWeightFor(history: { lastWeights: Map<number, number> } | undefined, setNumber: number): number | null {
  if (!history || history.lastWeights.size === 0) return null;
  const exact = history.lastWeights.get(setNumber);
  if (exact !== undefined) return exact;
  const numbers = [...history.lastWeights.keys()].sort((a, b) => a - b);
  return history.lastWeights.get(numbers[numbers.length - 1]) ?? null;
}

// New personal records: a done set heavier than every earlier session of that exercise. An exercise with no earlier
// weight has nothing to beat, so its first session is not a record.
export function newRecords(
  exercises: { name: string; sets: LoggedSet[] }[],
  history: Map<string, { best: number | null }>,
): { name: string; weight: number }[] {
  const records: { name: string; weight: number }[] = [];
  for (const exercise of exercises) {
    const best = history.get(key(exercise.name))?.best ?? null;
    if (best === null) continue;
    const heaviest = Math.max(...exercise.sets.filter((set) => set.done && set.weight.trim() !== '').map((set) => Number(set.weight)).filter(Number.isFinite), -Infinity);
    if (heaviest > best) records.push({ name: exercise.name, weight: heaviest });
  }
  return records;
}

// Which workout the plan page opens on: the one asked for, else today's first unfinished one, else the next one ahead,
// else the latest one.
export function defaultWorkoutId<T extends { id: string; assigned_on: string; finished: boolean }>(workouts: T[], today: string, asked: string | undefined): string | null {
  if (asked && workouts.some((workout) => workout.id === asked)) return asked;
  const todays = workouts.filter((workout) => workout.assigned_on === today);
  const open = todays.find((workout) => !workout.finished) ?? todays[0];
  if (open) return open.id;
  const ahead = workouts.filter((workout) => workout.assigned_on > today).sort((a, b) => a.assigned_on.localeCompare(b.assigned_on))[0];
  if (ahead) return ahead.id;
  const latest = [...workouts].sort((a, b) => b.assigned_on.localeCompare(a.assigned_on))[0];
  return latest?.id ?? null;
}
