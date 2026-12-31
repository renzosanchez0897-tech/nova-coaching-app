import { notFound } from 'next/navigation';
import { sectionTitleClass } from '@/components/styles';
import { loadImportedHistory } from '@/lib/clients/imported-history';
import { localIsoDate } from '@/lib/dates';
import { isUuid } from '@/lib/input';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { weekWorkout, type AssignedRow } from '@/lib/training-weeks';
import { AssignForm } from '../assign-form';
import { ImportedSections } from '../imported-sections';
import { TrainingWeeksView } from './training-weeks-view';
import { getT } from '@/lib/language/server';

// The training of this client: the workouts assigned in the app, then the imported programs and workout history.
export default async function TrainingPage({ params }: { params: Promise<{ id: string }> }) {
  const t = await getT();
  const viewer = await requireCoach();
  const { id } = await params;
  if (!isUuid(id)) notFound();

  const supabase = await createClient();
  const [assignmentsResult, workoutsResult, history] = await Promise.all([
    supabase
      .from('assignments')
      .select('id, workout_name, assigned_on, assignment_exercises(sets, set_logs(set_number, done))')
      .eq('client_id', id)
      .order('assigned_on', { ascending: false }),
    supabase.from('workouts').select('id, name').order('name'),
    loadImportedHistory(supabase, id),
  ]);
  if (assignmentsResult.error) throw assignmentsResult.error;
  if (workoutsResult.error) throw workoutsResult.error;
  const assigned = ((assignmentsResult.data ?? []) as unknown as AssignedRow[]).map(weekWorkout);
  const workouts = (workoutsResult.data ?? []) as { id: string; name: string }[];

  return (
    <>
      <section className="space-y-3" aria-labelledby="assign-title">
        <h2 id="assign-title" className={sectionTitleClass}>
          {t('Assign a workout')}
        </h2>
        <div className="rounded-lg border border-neutral-200 bg-white p-4 shadow-sm">
          <AssignForm clientId={id} workouts={workouts} />
        </div>
      </section>

      <section className="space-y-3" aria-labelledby="assignments-title">
        <h2 id="assignments-title" className={sectionTitleClass}>
          {t('Assigned workouts')}
        </h2>
        {assigned.length === 0 ? (
          <p className="text-neutral-700">{t('No workouts assigned yet.')}</p>
        ) : (
          <TrainingWeeksView clientId={id} workouts={assigned} serverToday={localIsoDate()} />
        )}
      </section>

      <ImportedSections
        profile={history.profile}
        weight={history.weight}
        checkIns={history.checkIns}
        intakes={history.intakes}
        answers={history.answers}
        programs={history.programs}
        mealPlans={history.mealPlans}
        workouts={history.workouts}
        clientId={id}
        canUsePlans={viewer.isOwner}
        checkInPhotos={history.checkInPhotos}
        canUploadPhotos={viewer.isOwner}
        only={['programs', 'workouts']}
      />
    </>
  );
}
