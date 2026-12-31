import Link from 'next/link';
import { notFound } from 'next/navigation';
import { WorkoutBuilder } from '@/components/workout-builder';
import { linkClass } from '@/components/styles';
import { isUuid } from '@/lib/input';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { getT } from '@/lib/language/server';

export default async function EditWorkoutPage({ params }: { params: Promise<{ id: string }> }) {
  const t = await getT();
  await requireCoach();
  const { id } = await params;
  if (!isUuid(id)) notFound();

  const supabase = await createClient();
  const [workoutResult, rowsResult, exercisesResult] = await Promise.all([
    supabase.from('workouts').select('id, name, notes').eq('id', id).maybeSingle(),
    supabase
      .from('workout_exercises')
      .select('exercise_id, sets, reps, rest_seconds, position')
      .eq('workout_id', id)
      .order('position'),
    supabase.from('exercises').select('id, name, muscle_group').order('name'),
  ]);
  if (workoutResult.error) throw workoutResult.error;
  if (rowsResult.error) throw rowsResult.error;
  if (exercisesResult.error) throw exercisesResult.error;
  const workout = workoutResult.data;
  if (!workout) notFound();

  const rows = (rowsResult.data ?? []) as { exercise_id: string; sets: number; reps: string; rest_seconds: number }[];
  const exercises = ((exercisesResult.data ?? []) as { id: string; name: string; muscle_group: string }[]).map((row) => ({
    id: row.id,
    name: row.name,
    muscleGroup: row.muscle_group,
  }));

  return (
    <>
      <p className="text-sm">
        <Link href="/coach/workouts" className={linkClass}>
          {t('Back to workouts')}
        </Link>
      </p>
      <h1 className="text-2xl font-semibold">{t('Edit workout')}</h1>
      <p className="text-sm text-neutral-700">{t('Changes apply to future assignments only. Workouts already given to clients stay as they were.')}</p>
      <WorkoutBuilder
        workoutId={workout.id}
        initialName={workout.name}
        initialNotes={workout.notes ?? ''}
        initialRows={rows.map((row) => ({
          exerciseId: row.exercise_id,
          sets: String(row.sets),
          reps: row.reps,
          restSeconds: String(row.rest_seconds),
        }))}
        exercises={exercises}
      />
    </>
  );
}
