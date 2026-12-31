import { CLIENT_WORKOUT_SELECT, flattenWorkoutVideos, type RawWorkout, type TodayWorkout } from './client-today';
import { isWeightUnit, type WeightUnit } from './constants';
import { addDays } from './dates';
import type { createClient } from './supabase/server';
import type { HistoryRow } from './workout-session';

type ClientSupabase = Awaited<ReturnType<typeof createClient>>;

// The plan page reads a week back (to log a missed day) and four weeks ahead.
export const PLAN_BACK_DAYS = 7;
export const PLAN_AHEAD_DAYS = 27;

// The unit the coach's account logs weights in. Set logs are stored in it, as on the Today page.
export async function loadAccountUnit(supabase: ClientSupabase, accountId: string): Promise<WeightUnit> {
  const { data, error } = await supabase.from('accounts').select('weight_unit').eq('id', accountId).single();
  if (error) throw error;
  if (!isWeightUnit(data.weight_unit)) throw new Error('Account weight unit is not kg or lb.');
  return data.weight_unit;
}

// The client's workouts around the date, oldest first, each with its exercises and set logs.
export async function loadPlanWorkouts(supabase: ClientSupabase, date: string): Promise<TodayWorkout[]> {
  const { data, error } = await supabase
    .from('assignments')
    .select(CLIENT_WORKOUT_SELECT)
    .gte('assigned_on', addDays(date, -PLAN_BACK_DAYS))
    .lte('assigned_on', addDays(date, PLAN_AHEAD_DAYS))
    .order('assigned_on')
    .order('workout_name')
    .order('position', { referencedTable: 'assignment_exercises' });
  if (error) throw error;
  return flattenWorkoutVideos((data ?? []) as unknown as RawWorkout[]);
}

// One workout for the logger, with the earlier sessions of the same exercises (for last session's weights and records).
// The row policies keep both reads to this client's own rows; a workout that is not theirs comes back as null.
export async function loadLoggerWorkout(supabase: ClientSupabase, id: string): Promise<{ workout: TodayWorkout; history: HistoryRow[] } | null> {
  const { data, error } = await supabase
    .from('assignments')
    .select(CLIENT_WORKOUT_SELECT)
    .eq('id', id)
    .order('position', { referencedTable: 'assignment_exercises' })
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const [workout] = flattenWorkoutVideos([data as unknown as RawWorkout]);
  const names = [...new Set(workout.assignment_exercises.map((exercise) => exercise.exercise_name))];
  if (names.length === 0) return { workout, history: [] };

  const { data: rows, error: historyError } = await supabase
    .from('assignment_exercises')
    .select('exercise_name, assignments!inner(assigned_on), set_logs(set_number, reps_done, weight, done)')
    .in('exercise_name', names)
    .neq('assignment_id', id)
    .lte('assignments.assigned_on', workout.assigned_on)
    .limit(400);
  // History only fills hints and records; without it the logger still works.
  if (historyError) return { workout, history: [] };
  const history = ((rows ?? []) as unknown as { exercise_name: string; assignments: { assigned_on: string } | { assigned_on: string }[]; set_logs: HistoryRow['sets'] }[]).map(
    (row) => ({
      exercise_name: row.exercise_name,
      assigned_on: (Array.isArray(row.assignments) ? row.assignments[0]?.assigned_on : row.assignments?.assigned_on) ?? '',
      sets: row.set_logs ?? [],
    }),
  );
  return { workout, history };
}
