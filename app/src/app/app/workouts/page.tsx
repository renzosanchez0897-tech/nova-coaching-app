import Link from 'next/link';
import { DayChips } from '@/components/client-app/day-chips';
import { Hero } from '@/components/client-app/hero';
import { Icon } from '@/components/client-app/icons';
import { TabSkeleton } from '@/components/client-app/skeleton';
import { LocalDateRedirect } from '@/components/local-date-redirect';
import { monthDayLabel } from '@/lib/client-home';
import { loadPlanWorkouts } from '@/lib/client-training';
import type { TodayExercise } from '@/lib/client-today';
import { isIsoDate } from '@/lib/dates';
import { isSecureLink } from '@/lib/exercise-video';
import { requireClient } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { estimateMinutes, workoutProgress } from '@/lib/today';
import { defaultWorkoutId, workoutStatus, type WorkoutStatus } from '@/lib/workout-session';
import { getT } from '@/lib/language/server';
import { useT } from '#language';

export async function generateMetadata() {
  const t = await getT();
  return { title: t('Training plan') };
}

const STATUS_DOT: Record<WorkoutStatus, string> = {
  'Not started': 'bg-[var(--ink-3)]',
  'In progress': 'bg-amber-400',
  Done: 'bg-[var(--good)]',
};

function target(exercise: TodayExercise): string {
  return exercise.track === 'strength' ? `${exercise.reps} reps` : (exercise.distance_or_time ?? exercise.reps);
}

// The training plan: the plan's workouts as day chips (a week back, four weeks ahead), the coach's program notes, and
// the chosen day's workout with its exercises. Start opens the full-screen logger; Guided opens it one exercise at a time.
export default async function TrainingPlanPage({ searchParams }: { searchParams: Promise<{ date?: string; w?: string }> }) {
  const t = await getT();
  await requireClient();
  const { date, w } = await searchParams;
  if (!date || !isIsoDate(date)) return <LocalDateRedirect path="/app/workouts" fallback={<TabSkeleton cards={[120, 360]} />} />;

  const supabase = await createClient();
  const workouts = (await loadPlanWorkouts(supabase, date)).map((workout) => ({ ...workout, progress: workoutProgress(workout.assignment_exercises) }));
  const selectedId = defaultWorkoutId(
    workouts.map((workout) => ({ id: workout.id, assigned_on: workout.assigned_on, finished: workout.progress.finishedAt !== null })),
    date,
    w,
  );
  const selected = workouts.find((workout) => workout.id === selectedId) ?? null;
  const programName = selected?.program_name ?? workouts.find((workout) => workout.program_name)?.program_name ?? t('Your training');
  const programNotes = selected?.program_notes ?? workouts.find((workout) => workout.program_notes)?.program_notes ?? null;
  const ahead = workouts.filter((workout) => workout.assigned_on >= date).length;

  return (
    <>
      <Hero
        eyebrow={t('Training plan · from your coach')}
        title={programName}
        subtitle={workouts.length === 0 ? t('Nothing scheduled yet') : t('{0} {1} in the next 4 weeks', ahead, ahead === 1 ? t('workout') : t('workouts'))}
      >
        {workouts.length > 0 && selected ? (
          <DayChips
            date={date}
            selected={selected.id}
            chips={workouts.map((workout, index) => ({
              id: workout.id,
              number: index + 1,
              name: workout.workout_name,
              day: workout.assigned_on === date ? t('Today') : t(monthDayLabel(workout.assigned_on)),
              done: workout.progress.finishedAt !== null,
            }))}
          />
        ) : null}
      </Hero>

      {programNotes ? (
        <details className="client-card group p-5">
          <summary className="flex min-h-8 cursor-pointer list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden">
            <span className="client-label">{t('Program notes')}</span>
            <Icon name="chevronDown" size={18} className="text-[var(--ink-3)] transition group-open:rotate-180" />
          </summary>
          <p className="mt-3 whitespace-pre-line text-[15px] leading-relaxed text-[var(--ink-2)]">{programNotes}</p>
        </details>
      ) : null}

      {selected ? (
        <WorkoutCard workout={selected} date={date} />
      ) : (
        <section className="client-card p-6 text-center">
          <p className="text-lg font-semibold text-[var(--ink)]">{t('No workouts scheduled')}</p>
          <p className="mt-1 text-[var(--ink-3)]">{t("Your coach hasn't added workouts for the next 4 weeks yet.")}</p>
        </section>
      )}

      <p className="pt-2 text-center text-xs text-[var(--ink-3)]">{t('Educational wellness tool, not medical advice.')}</p>
    </>
  );
}

function WorkoutCard({
  workout,
  date,
}: {
  workout: Awaited<ReturnType<typeof loadPlanWorkouts>>[number] & { progress: ReturnType<typeof workoutProgress> };
  date: string;
}) {
  const t = useT();
  const status = workoutStatus(workout.progress);
  const exercises = workout.assignment_exercises;
  const logHref = `/app/workouts/${workout.id}/log?date=${date}`;
  const verb = status === 'In progress' ? 'Resume' : status === 'Done' ? 'Review' : 'Start';
  return (
    <section className="client-card overflow-hidden" aria-labelledby="workout-title">
      <div className="space-y-1 p-5 pb-3">
        <div className="flex items-center justify-between gap-3">
          <p className="client-label">{t(monthDayLabel(workout.assigned_on))}</p>
          <p className="flex items-center gap-2 text-sm font-semibold text-[var(--ink-2)]">
            <span aria-hidden="true" className={`h-2.5 w-2.5 rounded-full ${STATUS_DOT[status]}`} />
            {t(status)}
          </p>
        </div>
        <h2 id="workout-title" className="text-2xl font-bold text-[var(--ink)]">
          {workout.workout_name}
        </h2>
        <p className="text-sm text-[var(--ink-3)]">
          {t('{0} {1} · about {2} min{3}', exercises.length, exercises.length === 1 ? t('exercise') : t('exercises'), estimateMinutes(exercises), workout.progress.done > 0 ? t(' · {0} of {1} sets done', workout.progress.done, workout.progress.total) : '')}
        </p>
        {workout.workout_notes ? <p className="whitespace-pre-line pt-2 text-[15px] text-[var(--ink-2)]">{workout.workout_notes}</p> : null}
      </div>

      <ul className="divide-y divide-[var(--card-line)] border-t border-[var(--card-line)]">
        {exercises.map((exercise) => (
          <li key={exercise.id} className="flex items-center gap-4 px-5 py-3">
            {isSecureLink(exercise.thumbnail_url) ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={exercise.thumbnail_url ?? undefined} alt="" className="h-12 w-12 shrink-0 rounded-xl object-cover" />
            ) : (
              <span className="client-tile-brand flex h-12 w-12 shrink-0 items-center justify-center rounded-xl">
                <Icon name="dumbbell" size={20} />
              </span>
            )}
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold text-[var(--ink)]">{exercise.exercise_name}</span>
              <span className="block text-sm text-[var(--ink-3)]">
                {exercise.group_label ? `${exercise.group_label} · ` : ''}
                {exercise.sets} {exercise.sets === 1 ? t('set') : t('sets')} · {t(target(exercise))}
              </span>
            </span>
          </li>
        ))}
      </ul>

      {/* Section 15, fix 1: both buttons stay inside the card. Guided shrinks to an icon on narrow screens. */}
      <div className="flex gap-2 border-t border-[var(--card-line)] p-4">
        <Link
          href={logHref}
          className="bg-primary flex min-h-12 min-w-0 flex-1 items-center justify-center gap-2 rounded-full px-4 font-bold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand)]"
        >
          <span className="truncate">
            {t(`${verb}|button`)} {workout.workout_name}
          </span>
          <span aria-hidden="true">▶</span>
        </Link>
        <Link
          href={`${logHref}&mode=guided`}
          aria-label={t('Guided: one exercise at a time')}
          className="flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-full border border-[var(--card-line)] px-4 font-semibold text-[var(--ink)] hover:bg-[var(--brand-tint)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand)]"
        >
          <Icon name="list" size={18} />
          <span className="hidden min-[350px]:inline">{t('Guided')}</span>
        </Link>
      </div>
    </section>
  );
}
