// The client's workout plan, split around today (build phase C5, read-only part). The client reads their own rows;
// the row policy keeps everything else out of reach.

export type DatedWorkout = { assigned_on: string };

// Upcoming: today and later, soonest first. Recent: before today, most recent first.
export function splitWorkouts<T extends DatedWorkout>(rows: T[], today: string): { upcoming: T[]; recent: T[] } {
  const upcoming = rows.filter((row) => row.assigned_on >= today).sort((a, b) => a.assigned_on.localeCompare(b.assigned_on));
  const recent = rows.filter((row) => row.assigned_on < today).sort((a, b) => b.assigned_on.localeCompare(a.assigned_on));
  return { upcoming, recent };
}
