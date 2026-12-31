import { addDays, weekStartOf } from './dates';
import { runs, type PeriodState, type RunResult } from './streaks';
import { STEP_GOAL_DEFAULT, weekDays, weeklyAverage } from './steps';
import type { createClient } from './supabase/server';
import { workoutProgress, type ExerciseLogs } from './today';

type ClientSupabase = Awaited<ReturnType<typeof createClient>>;

// How far back the Today page reads the client's own history: the streaks and the best streak use it.
export const TODAY_HISTORY_DAYS = 400;

export type TodaySetLog = { set_number: number; reps_done: number | null; weight: number | null; done: boolean; rpe: number | null; updated_at: string };
export type TodayExercise = {
  id: string;
  position: number;
  exercise_name: string;
  cue: string | null;
  sets: number;
  reps: string;
  rest_seconds: number;
  track: 'strength' | 'cardio' | 'timed';
  warmup_sets: number;
  distance_or_time: string | null;
  intensity: string | null;
  tempo: string | null;
  rest_text: string | null;
  ask_rpe: boolean;
  instructions: string | null;
  alternative_exercise_name: string | null;
  group_label: string | null;
  group_rounds: number | null;
  set_logs: TodaySetLog[];
  // The clip and thumbnail of the library exercise, when the exercise has one the client can see.
  video_url: string | null;
  thumbnail_url: string | null;
};
export type TodayWorkout = {
  id: string;
  workout_name: string;
  workout_notes: string | null;
  assigned_on: string;
  program_name: string | null;
  program_notes: string | null;
  assignment_exercises: TodayExercise[];
};

export type TodayData = {
  // The workouts assigned on the date, with their exercises and set logs.
  workouts: TodayWorkout[];
  // The next workout after the date, if one is assigned.
  nextWorkout: { workout_name: string; assigned_on: string } | null;
  // The Monday to Sunday week of the date: how many workouts were assigned and how many were completed.
  week: { assigned: number; completed: number };
  workoutStreak: RunResult;
  steps: {
    today: number | null;
    yesterday: number | null;
    goal: number;
    // Monday to Sunday of the week of the date. A day with no total is null.
    week: { day: string; steps: number | null }[];
    average: number | null;
    streak: RunResult;
    reachedToday: boolean;
  };
  checkin: {
    submitted: boolean;
    submittedAt: string | null;
    streak: RunResult;
    checkinDay: string | null;
    everyWeeks: number | null;
  };
};

// The columns a client reads for each exercise of a workout. The library exercise is embedded for its clip and thumbnail.
// assignment_exercises has two foreign keys to exercises (the main exercise and the swap option), so the embed names the
// main one; without the name PostgREST refuses the whole query (PGRST201). The row policy decides which library exercises
// this client can see (a hidden one comes back as null).
export const CLIENT_EXERCISE_SELECT =
  'id, position, exercise_name, cue, sets, reps, rest_seconds, track, warmup_sets, distance_or_time, intensity, tempo, rest_text, ask_rpe, instructions, alternative_exercise_name, group_label, group_rounds, exercise:exercises!assignment_exercises_exercise_id_fkey(video_url, thumbnail_url), set_logs(set_number, reps_done, weight, done, rpe, updated_at)';

// The columns a client reads for a workout, with its exercises.
export const CLIENT_WORKOUT_SELECT = `id, workout_name, workout_notes, assigned_on, program_name, program_notes, assignment_exercises(${CLIENT_EXERCISE_SELECT})`;

type RawExercise = Omit<TodayExercise, 'video_url' | 'thumbnail_url'> & {
  exercise: { video_url: string | null; thumbnail_url: string | null } | null;
};
export type RawWorkout = Omit<TodayWorkout, 'assignment_exercises'> & { assignment_exercises: RawExercise[] };

// PostgREST returns each library exercise as a nested object. The page reads its clip and thumbnail beside the exercise.
export function flattenWorkoutVideos(rows: RawWorkout[]): TodayWorkout[] {
  return rows.map((row) => ({
    ...row,
    assignment_exercises: row.assignment_exercises.map(({ exercise, ...rest }) => ({
      ...rest,
      video_url: exercise?.video_url ?? null,
      thumbnail_url: exercise?.thumbnail_url ?? null,
    })),
  }));
}

// Reads what the Today page shows for one client and one date. The reads are the client's own rows, so the row policies
// limit them to this client. A workout counts as completed when every set in it is done.
export async function loadTodayData(supabase: ClientSupabase, clientId: string, date: string): Promise<TodayData> {
  const oldest = addDays(date, -TODAY_HISTORY_DAYS);
  const [assignmentsResult, nextResult, logsResult, checkInsResult, formsResult, clientResult] = await Promise.all([
    supabase
      .from('assignments')
      .select(CLIENT_WORKOUT_SELECT)
      .gte('assigned_on', oldest)
      .lte('assigned_on', date)
      .order('assigned_on')
      .order('position', { referencedTable: 'assignment_exercises' }),
    supabase
      .from('assignments')
      .select('workout_name, assigned_on')
      .gt('assigned_on', date)
      .order('assigned_on')
      .limit(1),
    supabase
      .from('daily_logs')
      .select('log_date, steps')
      .gte('log_date', oldest)
      .lte('log_date', date)
      .not('steps', 'is', null),
    supabase.from('check_ins').select('week_start, updated_at').gte('week_start', oldest).lte('week_start', date),
    supabase
      .from('form_submissions')
      .select('for_date, submitted_at, forms(type)')
      .gte('for_date', oldest)
      .lte('for_date', date),
    supabase.from('clients').select('checkin_day, checkin_every_weeks, checkins_enabled, daily_step_goal').eq('id', clientId).single(),
  ]);
  for (const result of [assignmentsResult, nextResult, logsResult, checkInsResult, formsResult, clientResult]) {
    if (result.error) throw result.error;
  }

  // Workouts. A week is completed when every workout assigned in it is completed.
  const assignments = flattenWorkoutVideos((assignmentsResult.data ?? []) as unknown as RawWorkout[]);
  const currentWeek = weekStartOf(date);
  const weekFirst = weekStartOf(oldest);
  const weekTally = new Map<string, { assigned: number; completed: number }>();
  for (const workout of assignments) {
    const progress = workoutProgress(workout.assignment_exercises as ExerciseLogs[]);
    const done = progress.total > 0 && progress.done === progress.total;
    const week = weekStartOf(workout.assigned_on);
    const tally = weekTally.get(week) ?? { assigned: 0, completed: 0 };
    tally.assigned += 1;
    if (done) tally.completed += 1;
    weekTally.set(week, tally);
  }
  const workoutState = (week: string): PeriodState => {
    const tally = weekTally.get(week);
    if (!tally || tally.assigned === 0) return 'neutral';
    if (tally.completed === tally.assigned) return 'counted';
    return week === currentWeek ? 'neutral' : 'broken';
  };
  const nextRow = (nextResult.data ?? [])[0] as { workout_name: string; assigned_on: string } | undefined;

  // Steps. A day counts when its total reaches the goal. Today counts once it does; until then it is neutral.
  const raw = clientResult.data as { checkin_day: string | null; checkin_every_weeks: number | null; checkins_enabled: boolean; daily_step_goal: number | null };
  // With check-ins off there is no schedule to show.
  const clientRow = raw.checkins_enabled ? raw : { ...raw, checkin_day: null, checkin_every_weeks: null };
  const goal = clientRow.daily_step_goal ?? STEP_GOAL_DEFAULT;
  const stepsByDay = new Map<string, number>();
  for (const row of (logsResult.data ?? []) as { log_date: string; steps: number | string }[]) {
    stepsByDay.set(row.log_date, Number(row.steps));
  }
  const dayStreak = runs(oldest, date, 1, (day) => {
    const value = stepsByDay.get(day);
    if (value !== undefined && value >= goal) return 'counted';
    return day === date ? 'neutral' : 'broken';
  });
  const todaySteps = stepsByDay.get(date) ?? null;

  // Check-ins. A week counts when there is a check-in in it, from the fixed check-in or from the form.
  const submittedWeeks = new Map<string, string>();
  const noteSubmitted = (week: string, at: string | null) => {
    const previous = submittedWeeks.get(week);
    if (previous === undefined || (at !== null && at > previous)) submittedWeeks.set(week, at ?? '');
  };
  for (const row of (checkInsResult.data ?? []) as { week_start: string; updated_at: string | null }[]) {
    noteSubmitted(weekStartOf(row.week_start), row.updated_at);
  }
  for (const row of (formsResult.data ?? []) as unknown as { for_date: string; submitted_at: string | null; forms: { type: string } | null }[]) {
    if (row.forms?.type !== 'check_in') continue;
    noteSubmitted(weekStartOf(row.for_date), row.submitted_at);
  }
  const checkinState = (week: string): PeriodState => {
    if (submittedWeeks.has(week)) return 'counted';
    return week === currentWeek ? 'neutral' : 'broken';
  };
  const checkinStreak = runs(weekFirst, currentWeek, 7, checkinState);
  const submittedAtThisWeek = submittedWeeks.get(currentWeek) ?? null;

  const week = weekDays(date);
  const weekSteps = week.map((day) => ({ day, steps: stepsByDay.get(day) ?? null }));

  return {
    workouts: assignments.filter((workout) => workout.assigned_on === date),
    nextWorkout: nextRow ? { workout_name: nextRow.workout_name, assigned_on: nextRow.assigned_on } : null,
    week: weekTally.get(currentWeek) ?? { assigned: 0, completed: 0 },
    workoutStreak: runs(weekFirst, currentWeek, 7, workoutState),
    steps: {
      today: todaySteps,
      yesterday: stepsByDay.get(addDays(date, -1)) ?? null,
      goal,
      week: weekSteps,
      average: weeklyAverage(stepsByDay, week),
      streak: dayStreak,
      reachedToday: todaySteps !== null && todaySteps >= goal,
    },
    checkin: {
      submitted: submittedAtThisWeek !== null,
      submittedAt: submittedAtThisWeek === null || submittedAtThisWeek === '' ? null : submittedAtThisWeek,
      streak: checkinStreak,
      checkinDay: clientRow.checkin_day,
      everyWeeks: clientRow.checkin_every_weeks,
    },
  };
}
