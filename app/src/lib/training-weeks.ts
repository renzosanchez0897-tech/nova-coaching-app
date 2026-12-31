// The coach's Training tab: a client's assigned workouts by week, Monday to Sunday. Pure: the caller passes today in.
import { monthDayLabel } from './client-home';
import { addDays, weekStartOf } from './dates';
import { workoutProgress } from './today';

export type AssignedRow = {
  id: string;
  workout_name: string;
  assigned_on: string;
  assignment_exercises: { sets: number; set_logs: { set_number: number; done: boolean }[] }[];
};
export type WeekWorkout = { id: string; name: string; date: string; done: number; total: number };
export type TrainingWeek = { start: string; workouts: WeekWorkout[]; finished: number };
export type TrainingWeeks = { current: TrainingWeek; upcoming: TrainingWeek[]; earlier: TrainingWeek[] };

// What a row says beside the workout. A workout with no sets to log, or one still to come, says nothing.
export type WorkoutNote = { kind: 'done' | 'partial' | 'missed'; label: string } | null;

export function weekWorkout(row: AssignedRow): WeekWorkout {
  const { done, total } = workoutProgress(row.assignment_exercises);
  return { id: row.id, name: row.workout_name, date: row.assigned_on, done, total };
}

const isFinished = (workout: WeekWorkout) => workout.total > 0 && workout.done >= workout.total;

function weekOf(start: string, workouts: WeekWorkout[]): TrainingWeek {
  const ordered = [...workouts].sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
  return { start, workouts: ordered, finished: ordered.filter(isFinished).length };
}

/** This week (also when it is empty), the weeks after it soonest first, and the weeks before it latest first. */
export function trainingWeeks(workouts: WeekWorkout[], today: string): TrainingWeeks {
  const byWeek = new Map<string, WeekWorkout[]>();
  for (const workout of workouts) {
    const start = weekStartOf(workout.date);
    byWeek.set(start, [...(byWeek.get(start) ?? []), workout]);
  }
  const thisWeek = weekStartOf(today);
  const weeks = [...byWeek].map(([start, rows]) => weekOf(start, rows)).sort((a, b) => a.start.localeCompare(b.start));
  return {
    current: weekOf(thisWeek, byWeek.get(thisWeek) ?? []),
    upcoming: weeks.filter((week) => week.start > thisWeek),
    earlier: weeks.filter((week) => week.start < thisWeek).reverse(),
  };
}

export function workoutNote(workout: WeekWorkout, today: string): WorkoutNote {
  if (isFinished(workout)) return { kind: 'done', label: 'Done' };
  if (workout.done > 0) return { kind: 'partial', label: `${workout.done} of ${workout.total} sets` };
  if (workout.total > 0 && workout.date < today) return { kind: 'missed', label: 'Not logged' };
  return null;
}

/** "Dec 14 – 20", "Dec 28 – Jan 3", and the year when the week starts in another year than today. */
export function weekLabel(start: string, today: string): string {
  const end = addDays(start, 6);
  const sameMonth = start.slice(0, 7) === end.slice(0, 7);
  const range = `${monthDayLabel(start)} – ${sameMonth ? Number(end.slice(8)) : monthDayLabel(end)}`;
  return start.slice(0, 4) === today.slice(0, 4) ? range : `${range}, ${start.slice(0, 4)}`;
}
