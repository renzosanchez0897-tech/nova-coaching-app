import Link from 'next/link';
import { notFound } from 'next/navigation';
import { removeAssignment } from '@/app/_actions/assignments';
import { ConfirmForm } from '@/components/confirm-form';
import { SubmitButton } from '@/components/submit-button';
import { cardClass, linkClass, sectionTitleClass } from '@/components/styles';
import { isUuid } from '@/lib/input';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { getT } from '@/lib/language/server';

type SetLog = { set_number: number; reps_done: number | null; weight: number | null; done: boolean };

type ExerciseRow = {
  id: string;
  position: number;
  exercise_name: string;
  cue: string | null;
  sets: number;
  reps: string;
  rest_seconds: number;
  set_logs: SetLog[];
};

export default async function AssignmentPage({
  params,
}: {
  params: Promise<{ id: string; assignmentId: string }>;
}) {
  const t = await getT();
  await requireCoach();
  const { id, assignmentId } = await params;
  if (!isUuid(id) || !isUuid(assignmentId)) notFound();

  const supabase = await createClient();
  const [assignmentResult, accountResult] = await Promise.all([
    supabase
      .from('assignments')
      .select(
        'id, workout_name, workout_notes, assigned_on, assignment_exercises(id, position, exercise_name, cue, sets, reps, rest_seconds, set_logs(set_number, reps_done, weight, done))',
      )
      .eq('id', assignmentId)
      .eq('client_id', id)
      .order('position', { referencedTable: 'assignment_exercises' })
      .maybeSingle(),
    supabase.from('accounts').select('weight_unit').single(),
  ]);
  if (assignmentResult.error) throw assignmentResult.error;
  if (accountResult.error) throw accountResult.error;
  const assignment = assignmentResult.data;
  if (!assignment) notFound();

  const unit = accountResult.data.weight_unit;
  const exercises = (assignment.assignment_exercises ?? []) as ExerciseRow[];

  return (
    <>
      <section className="space-y-2">
        <p className="text-sm">
          <Link href={`/coach/clients/${id}`} className={linkClass}>
            {t('Back to client')}
          </Link>
        </p>
        <h1 className="text-2xl font-semibold">{assignment.workout_name}</h1>
        <p className="text-sm text-neutral-700">{t('Assigned for {0}', assignment.assigned_on)}</p>
        {assignment.workout_notes ? <p className="text-neutral-800">{assignment.workout_notes}</p> : null}
      </section>

      <section className="space-y-4" aria-labelledby="logs-title">
        <h2 id="logs-title" className={sectionTitleClass}>
          {t('Logged sets')}
        </h2>
        {exercises.map((exercise) => (
          <article key={exercise.id} className={`${cardClass} space-y-3`}>
            <h3 className="font-semibold text-neutral-900">{exercise.exercise_name}</h3>
            <p className="text-sm text-neutral-700">
              {t('{0} sets of {1} · rest {2}s', exercise.sets, exercise.reps, exercise.rest_seconds)}
            </p>
            <ol className="space-y-1 text-sm">
              {Array.from({ length: exercise.sets }, (_, index) => index + 1).map((setNumber) => {
                const log = exercise.set_logs.find((item) => item.set_number === setNumber);
                return (
                  <li key={setNumber} className="flex flex-wrap gap-x-4">
                    <span className="font-medium">{t('Set {0}', setNumber)}</span>
                    {log ? (
                      <span>
                        {log.reps_done ?? '-'} reps
                        {log.weight !== null ? t(' at {0} {1}', log.weight, unit) : ''}
                        {log.done ? ` ${t('(done)')}` : ` ${t('(not marked done)')}`}
                      </span>
                    ) : (
                      <span className="text-neutral-600">{t('Not logged')}</span>
                    )}
                  </li>
                );
              })}
            </ol>
          </article>
        ))}
        {exercises.length === 0 ? <p className="text-neutral-700">{t('This workout has no exercises.')}</p> : null}
      </section>

      <section className={`${cardClass} space-y-3`} aria-labelledby="remove-title">
        <h2 id="remove-title" className={sectionTitleClass}>
          {t('Remove this workout')}
        </h2>
        <p className="text-sm text-neutral-700">{t('Removing it also deletes the sets the client logged for it.')}</p>
        <ConfirmForm
          action={removeAssignment}
          message={t('Remove this workout? Its logged sets will be deleted too.')}
        >
          <input type="hidden" name="clientId" value={id} />
          <input type="hidden" name="assignmentId" value={assignmentId} />
          <SubmitButton label={t('Remove workout')} pendingLabel={t('Removing...')} variant="secondary" />
        </ConfirmForm>
      </section>
    </>
  );
}
