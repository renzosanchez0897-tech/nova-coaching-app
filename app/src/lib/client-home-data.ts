import { loadDayDiet } from './client-diet';
import {
  buildTodos,
  checkInSchedule,
  checkInStreakWeeks,
  consistencyPercent,
  lastSevenDays,
  monthCheckIns,
  nextCheckIn,
  type CheckInSchedule,
  type MonthCheckIns,
  type NextCheckIn,
  type TodoItem,
} from './client-home';
import { loadMyProgress } from './client-progress';
import { isWeightUnit, type WeightUnit } from './constants';
import { addDays, weekStartOf } from './dates';
import type { createClient } from './supabase/server';
import { daysBetween, workoutProgress, type ExerciseLogs } from './today';

type ClientSupabase = Awaited<ReturnType<typeof createClient>>;

// The reads behind the client Home and the To-Do badge. The rules for what counts live in client-home.ts.

// A form submission and the type of its form (check-in or daily habits). The type is on the form, read through the embed.
function formRows(data: unknown): { for_date: string; form_type: string }[] {
  return ((data ?? []) as { for_date: string; forms: { type: string } | { type: string }[] | null }[]).map((row) => ({
    for_date: row.for_date,
    form_type: (Array.isArray(row.forms) ? row.forms[0]?.type : row.forms?.type) ?? '',
  }));
}

export type HomeData = {
  date: string;
  teamName: string;
  unit: WeightUnit;
  todos: TodoItem[];
  week: { done: number; total: number; consistency: number | null };
  schedule: CheckInSchedule | null;
  next: NextCheckIn | null;
  submittedThisCycle: boolean;
  lastCheckIn: string | null;
  streakWeeks: number;
  month: MonthCheckIns | null;
  steps: { goal: number; today: number | null; days: { date: string; steps: number | null }[] };
  weight: { latestKg: number | null; latestOn: string | null; firstCheckInKg: number | null; checkInsWithWeight: number };
};

type DailyLogRow = {
  log_date: string;
  steps: number | string | null;
  weight_kg: number | string | null;
  sleep_hours: number | string | null;
  energy: number | null;
  mood: number | null;
  notes: string | null;
};

function hasDailyEntry(row: DailyLogRow): boolean {
  return row.weight_kg !== null || row.sleep_hours !== null || row.energy !== null || row.mood !== null || (row.notes ?? '') !== '';
}

// Reads the Home for one client and one date (the device's date). Every read is the client's own rows.
export async function loadHome(
  supabase: ClientSupabase,
  viewer: { clientId: string; accountId: string },
  date: string,
): Promise<HomeData> {
  const weekStart = weekStartOf(date);
  const stepsFrom = addDays(date, -6);
  const logsFrom = stepsFrom < weekStart ? stepsFrom : weekStart;
  const [accountResult, prefsResult, clientResult, workoutsResult, completionsResult, logsResult, latestWeightResult, checkInsResult, formsResult, diet, progress] =
    await Promise.all([
      supabase.from('accounts').select('name, weight_unit').eq('id', viewer.accountId).single(),
      supabase.from('client_preferences').select('weight_unit').eq('client_id', viewer.clientId).maybeSingle(),
      supabase.from('clients').select('checkin_day, checkin_every_weeks, checkins_enabled, checkins_start_on, daily_step_goal').eq('id', viewer.clientId).single(),
      supabase
        .from('assignments')
        .select('id, workout_name, assigned_on, assignment_exercises(sets, set_logs(set_number, done))')
        .gte('assigned_on', weekStart)
        .lte('assigned_on', date)
        .order('assigned_on'),
      supabase.from('meal_completions').select('meal_id, log_date').eq('client_id', viewer.clientId).gte('log_date', weekStart).lte('log_date', date),
      supabase
        .from('daily_logs')
        .select('log_date, steps, weight_kg, sleep_hours, energy, mood, notes')
        .gte('log_date', logsFrom)
        .lte('log_date', date),
      supabase.from('daily_logs').select('log_date, weight_kg').not('weight_kg', 'is', null).lte('log_date', date).order('log_date', { ascending: false }).limit(1),
      supabase.from('check_ins').select('week_start').lte('week_start', date),
      supabase.from('form_submissions').select('for_date, forms(type)').lte('for_date', date),
      loadDayDiet(supabase, viewer.clientId, date),
      loadMyProgress(supabase),
    ]);
  for (const result of [accountResult, prefsResult, clientResult, workoutsResult, completionsResult, logsResult, latestWeightResult, checkInsResult, formsResult]) {
    if (result.error) throw result.error;
  }

  const account = accountResult.data as { name: string; weight_unit: string };
  const preferred = (prefsResult.data as { weight_unit: string } | null)?.weight_unit ?? '';
  const unit: WeightUnit = isWeightUnit(preferred) ? preferred : isWeightUnit(account.weight_unit) ? account.weight_unit : 'lb';
  const client = clientResult.data as {
    checkin_day: string | null;
    checkin_every_weeks: number | null;
    checkins_enabled: boolean;
    checkins_start_on: string | null;
    daily_step_goal: number | null;
  };
  const schedule = client.checkins_enabled ? checkInSchedule(client.checkin_day, client.checkin_every_weeks, client.checkins_start_on) : null;

  // Check-ins: the older fixed check-in (by week) and the coach's check-in form (by day).
  const forms = formRows(formsResult.data);
  const checkInDates = [
    ...((checkInsResult.data ?? []) as { week_start: string }[]).map((row) => row.week_start),
    ...forms.filter((row) => row.form_type === 'check_in').map((row) => row.for_date),
  ].sort();
  const lastCheckIn = checkInDates.length > 0 ? checkInDates[checkInDates.length - 1] : null;
  const next = schedule ? nextCheckIn(schedule, date, lastCheckIn) : null;
  const submittedThisCycle = lastCheckIn !== null && weekStartOf(lastCheckIn) === weekStart;

  // Daily log: a day counts when it has a fixed log entry (not steps alone) or a daily habits form.
  const logs = (logsResult.data ?? []) as DailyLogRow[];
  const loggedDays = new Set([
    ...logs.filter(hasDailyEntry).map((row) => row.log_date),
    ...forms.filter((row) => row.form_type === 'daily_habits').map((row) => row.for_date),
  ]);

  // Workouts: done when every set is done.
  const workouts = ((workoutsResult.data ?? []) as unknown as { id: string; workout_name: string; assigned_on: string; assignment_exercises: ExerciseLogs[] }[]).map(
    (workout) => {
      const progress = workoutProgress(workout.assignment_exercises);
      return { ...workout, done: progress.total > 0 && progress.done === progress.total, sets: progress };
    },
  );

  const todos = buildTodos({
    date,
    meals: diet.meals,
    workoutsToday: workouts.filter((workout) => workout.assigned_on === date),
    loggedToday: loggedDays.has(date),
    schedule,
    next,
    submittedThisCycle,
  });

  // This week so far: the plan's meals each day, the workouts assigned, one daily log a day and the check-in if due.
  const days = Math.max(1, daysBetween(weekStart, date) + 1);
  const mealIds = new Set(diet.meals.map((meal) => meal.id));
  const mealsDone = ((completionsResult.data ?? []) as { meal_id: string }[]).filter((row) => mealIds.has(row.meal_id)).length;
  let weekDays = 0;
  for (let day = weekStart; day <= date; day = addDays(day, 1)) if (loggedDays.has(day)) weekDays += 1;
  const checkinThisWeek = schedule && next && (next.dueNow || submittedThisCycle) ? 1 : 0;
  const total = diet.meals.length * days + workouts.length + days + checkinThisWeek;
  const done = mealsDone + workouts.filter((workout) => workout.done).length + weekDays + (checkinThisWeek && submittedThisCycle ? 1 : 0);

  // Steps for the last seven days.
  const stepsByDay = new Map(logs.filter((row) => row.steps !== null).map((row) => [row.log_date, Number(row.steps)]));

  // Weight: the newest of the daily log and the weekly check-ins; the first check-in's weight for the change.
  const withWeight = progress.filter((point) => point.weightKg !== null);
  const latestLog = ((latestWeightResult.data ?? []) as { log_date: string; weight_kg: number | string }[])[0];
  const latestCheckIn = withWeight[withWeight.length - 1];
  let latestKg: number | null = null;
  let latestOn: string | null = null;
  if (latestLog) {
    latestKg = Number(latestLog.weight_kg);
    latestOn = latestLog.log_date;
  }
  if (latestCheckIn && (latestOn === null || latestCheckIn.date > latestOn)) {
    latestKg = latestCheckIn.weightKg;
    latestOn = latestCheckIn.date;
  }

  return {
    date,
    teamName: account.name,
    unit,
    todos,
    week: { done, total, consistency: consistencyPercent(done, total) },
    schedule,
    next,
    submittedThisCycle,
    lastCheckIn,
    streakWeeks: schedule ? checkInStreakWeeks(checkInDates, schedule.everyWeeks, date) : checkInStreakWeeks(checkInDates, 1, date),
    month: schedule && next ? monthCheckIns({ schedule, today: date, checkInDates, anchorDue: next.dueOn }) : null,
    steps: {
      goal: client.daily_step_goal ?? 10000,
      today: stepsByDay.get(date) ?? null,
      days: lastSevenDays(date).map((day) => ({ date: day, steps: stepsByDay.get(day) ?? null })),
    },
    weight: { latestKg, latestOn, firstCheckInKg: withWeight[0]?.weightKg ?? null, checkInsWithWeight: withWeight.length },
  };
}
