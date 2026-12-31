import { WorkoutBuilder } from '@/components/workout-builder';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { getT } from '@/lib/language/server';

export default async function NewWorkoutPage() {
  const t = await getT();
  await requireCoach();
  const supabase = await createClient();
  const { data, error } = await supabase.from('exercises').select('id, name, muscle_group').order('name');
  if (error) throw error;
  const exercises = ((data ?? []) as { id: string; name: string; muscle_group: string }[]).map((row) => ({
    id: row.id,
    name: row.name,
    muscleGroup: row.muscle_group,
  }));

  return (
    <>
      <h1 className="text-2xl font-semibold">{t('New workout')}</h1>
      <WorkoutBuilder workoutId={null} initialName="" initialNotes="" initialRows={[]} exercises={exercises} />
    </>
  );
}
