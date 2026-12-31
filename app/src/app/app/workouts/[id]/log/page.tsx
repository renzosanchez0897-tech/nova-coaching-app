import { notFound } from 'next/navigation';
import { WorkoutLogger, type ExerciseHint } from '@/components/client-app/workout-logger';
import { loadAccountUnit, loadLoggerWorkout } from '@/lib/client-training';
import { isIsoDate } from '@/lib/dates';
import { isUuid } from '@/lib/input';
import { requireClient } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { exerciseHistory } from '@/lib/workout-session';
import { getT } from '@/lib/language/server';

export async function generateMetadata() {
  const t = await getT();
  return { title: t('Log workout') };
}

// The full-screen workout logger for one of the client's workouts. ?mode=guided shows one exercise at a time.
export default async function WorkoutLogPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ date?: string; mode?: string }>;
}) {
  const viewer = await requireClient();
  const { id } = await params;
  const { date, mode } = await searchParams;
  if (!isUuid(id)) notFound();

  const supabase = await createClient();
  const [loaded, unit] = await Promise.all([loadLoggerWorkout(supabase, id), loadAccountUnit(supabase, viewer.accountId)]);
  if (!loaded) notFound();
  const { workout, history } = loaded;

  const byName = exerciseHistory(history);
  const hints: Record<string, ExerciseHint> = {};
  for (const exercise of workout.assignment_exercises) {
    const entry = byName.get(exercise.exercise_name.trim().toLowerCase());
    hints[exercise.id] = { last: entry ? [...entry.lastWeights.entries()] : [], best: entry?.best ?? null };
  }

  return (
    <WorkoutLogger
      workout={workout}
      unit={unit}
      date={date && isIsoDate(date) ? date : workout.assigned_on}
      guided={mode === 'guided'}
      hints={hints}
    />
  );
}
