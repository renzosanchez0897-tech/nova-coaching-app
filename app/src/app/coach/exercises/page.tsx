import Link from 'next/link';
import { createExercise } from '@/app/_actions/exercises';
import { cardClass, linkClass, sectionTitleClass } from '@/components/styles';
import { ExerciseVideo } from '@/components/today/exercise-video';
import { videoKind } from '@/lib/exercise-video';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { DeleteExerciseForm } from './delete-exercise-form';
import { ExerciseForm } from './exercise-form';
import { getT } from '@/lib/language/server';

type ExerciseRow = {
  id: string;
  name: string;
  muscle_group: string;
  equipment: string | null;
  account_id: string | null;
  thumbnail_url: string | null;
  video_url: string | null;
};

export default async function ExercisesPage() {
  const t = await getT();
  const viewer = await requireCoach();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('exercises')
    .select('id, name, muscle_group, equipment, account_id, thumbnail_url, video_url')
    .order('muscle_group')
    .order('name');
  if (error) throw error;
  const exercises = (data ?? []) as ExerciseRow[];

  return (
    <>
      <section className="space-y-4">
        <h1 className="text-2xl font-semibold">{t('Exercises')}</h1>
        <div className={cardClass}>
          <h2 className={`${sectionTitleClass} mb-3`}>{t('Add an exercise')}</h2>
          <ExerciseForm action={createExercise} submitLabel={t('Add exercise')} />
        </div>
      </section>

      <section className="space-y-3" aria-labelledby="library-title">
        <h2 id="library-title" className={sectionTitleClass}>
          {t('Library')}
        </h2>
        {exercises.length === 0 ? (
          <p className="text-neutral-700">{t('No exercises yet.')}</p>
        ) : (
          <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200 bg-white">
            {exercises.map((exercise) => (
              <li key={exercise.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                <div className="flex min-w-0 items-center gap-3">
                  {videoKind(exercise.video_url) ? (
                    <ExerciseVideo look="frame" src={exercise.video_url} thumbnail={exercise.thumbnail_url} name={exercise.name} />
                  ) : (
                    <div className="h-12 w-12 shrink-0 overflow-hidden rounded-md bg-primary-soft">
                      {exercise.thumbnail_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={exercise.thumbnail_url} alt="" className="h-full w-full object-cover" />
                      ) : (
                        <span aria-hidden="true" className="flex h-full w-full items-center justify-center text-lg font-semibold text-primary">
                          {exercise.name.charAt(0)}
                        </span>
                      )}
                    </div>
                  )}
                  <div>
                    <p className="font-medium text-neutral-900">{exercise.name}</p>
                    <p className="text-sm text-neutral-700">
                      {t(exercise.muscle_group)}
                      {exercise.equipment ? ` · ${t(exercise.equipment)}` : ''}
                      {exercise.account_id === null ? ` ${t('· Starter')}` : ''}
                    </p>
                  </div>
                </div>
                {exercise.account_id === viewer.accountId ? (
                  <div className="flex items-start gap-4">
                    <Link href={`/coach/exercises/${exercise.id}`} className={linkClass}>
                      {t('Edit')}
                    </Link>
                    <DeleteExerciseForm exerciseId={exercise.id} name={exercise.name} />
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
