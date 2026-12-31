import Link from 'next/link';
import { notFound } from 'next/navigation';
import { updateExercise } from '@/app/_actions/exercises';
import { cardClass, linkClass } from '@/components/styles';
import { isUuid } from '@/lib/input';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { ExerciseForm } from '../exercise-form';
import { getT } from '@/lib/language/server';

export default async function EditExercisePage({ params }: { params: Promise<{ id: string }> }) {
  const t = await getT();
  const viewer = await requireCoach();
  const { id } = await params;
  if (!isUuid(id)) notFound();

  const supabase = await createClient();
  const { data: exercise, error } = await supabase
    .from('exercises')
    .select('id, name, muscle_group, equipment, cue, account_id')
    .eq('id', id)
    .maybeSingle();
  if (error) throw error;
  if (!exercise) notFound();

  const isOwnExercise = exercise.account_id === viewer.accountId;

  return (
    <div className={`${cardClass} space-y-4`}>
      <p className="text-sm">
        <Link href="/coach/exercises" className={linkClass}>
          {t('Back to exercises')}
        </Link>
      </p>
      <h1 className="text-2xl font-semibold">{exercise.name}</h1>
      {isOwnExercise ? (
        <ExerciseForm
          action={updateExercise.bind(null, exercise.id)}
          submitLabel={t('Save exercise')}
          initial={{
            name: exercise.name,
            muscleGroup: exercise.muscle_group,
            equipment: exercise.equipment ?? '',
            cue: exercise.cue ?? '',
          }}
        />
      ) : (
        <p className="text-neutral-700">{t('Starter exercises cannot be changed.')}</p>
      )}
    </div>
  );
}
