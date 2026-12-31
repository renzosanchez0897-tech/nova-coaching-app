import { LocalTime } from '@/components/local-time';
import { ExerciseVideo } from '@/components/today/exercise-video';
import { StreakChip } from '@/components/today/streak-chip';
import { cardClass, sectionTitleClass } from '@/components/styles';
import { SetRow } from '@/app/app/today/set-row';
import type { TodayExercise, TodayWorkout } from '@/lib/client-today';
import type { WeightUnit } from '@/lib/constants';
import type { RunResult } from '@/lib/streaks';
import { isMilestone, WEEK_MILESTONES } from '@/lib/streaks';
import { estimateMinutes, shortDateLabel, workoutProgress } from '@/lib/today';
import { useT } from '#language';
import type { Translate } from '@/lib/language/translate';

// The one-line plan of an exercise: "2 warm-up + 4 × 6-8 · RPE 8 · rest 90s".
function planLine(exercise: TodayExercise, t: Translate): string {
  const warmup = exercise.warmup_sets > 0 ? t('{0} warm-up + ', exercise.warmup_sets) : '';
  const target = exercise.track === 'strength' ? exercise.reps : (exercise.distance_or_time ?? exercise.reps);
  const parts = [`${warmup}${exercise.sets} × ${target}`];
  if (exercise.intensity) parts.push(exercise.intensity);
  if (exercise.tempo) parts.push(t('tempo {0}', exercise.tempo));
  parts.push(t('rest {0}', exercise.rest_text ?? `${exercise.rest_seconds}s`));
  return parts.join(' · ');
}

// Exercises that sit next to each other with the same group label form one group. Each group opens with a header.
function groupHeader(exercises: TodayExercise[], index: number): { label: string; rounds: number | null } | null {
  const current = exercises[index];
  if (!current || !current.group_label) return null;
  const previous = exercises[index - 1];
  if (previous && previous.group_label === current.group_label && previous.group_rounds === current.group_rounds) return null;
  return { label: current.group_label, rounds: current.group_rounds };
}

// One workout's contents: the program, the notes, and each exercise with its clip and its sets to log. The Today page and
// the Workouts tab both show it, so a set logged on either one is the same log. Today is the short view: an exercise's
// cue, instructions and swap option sit behind a "How to do it" disclosure, so the sets stay in front.
export function WorkoutBody({ unit, workout, compact = false }: { unit: WeightUnit; workout: TodayWorkout; compact?: boolean }) {
  const t = useT();
  const progress = workoutProgress(workout.assignment_exercises);

  return (
    <div className="space-y-4">
      {workout.program_name ? (
        <div className="space-y-1 rounded-md bg-primary-soft p-3">
          <p className="text-sm font-medium text-primary">{t('Program: {0}', workout.program_name)}</p>
          {workout.program_notes ? <p className="whitespace-pre-line text-sm text-neutral-900">{workout.program_notes}</p> : null}
        </div>
      ) : null}
      <div className="space-y-1">
        <p className="text-sm text-neutral-700">
          {t('{0} exercises · about {1} min', workout.assignment_exercises.length, estimateMinutes(workout.assignment_exercises))}
        </p>
        {progress.finishedAt ? (
          <p className="text-sm font-medium text-primary">
            {t('Workout done ✓ · finished')} <LocalTime iso={progress.finishedAt} />
          </p>
        ) : null}
      </div>
      {workout.workout_notes ? <p className="whitespace-pre-line text-neutral-800">{workout.workout_notes}</p> : null}

      {workout.assignment_exercises.map((exercise, index) => {
        const header = groupHeader(workout.assignment_exercises, index);
        const hasNotes = Boolean(exercise.cue || exercise.instructions || exercise.alternative_exercise_name);
        const notes = (
          <>
            {exercise.cue ? <p className="text-sm text-neutral-700">{exercise.cue}</p> : null}
            {exercise.instructions ? <p className="whitespace-pre-line text-sm text-neutral-900">{exercise.instructions}</p> : null}
            {exercise.alternative_exercise_name ? (
              <p className="text-sm text-neutral-700">{t('Swap option: {0}', exercise.alternative_exercise_name)}</p>
            ) : null}
          </>
        );
        return (
          <div key={exercise.id} className="space-y-3">
            {header ? (
              <p className="rounded-md bg-accent-soft px-3 py-2 text-sm font-medium text-neutral-900">
                {t(header.label)}
                {header.rounds ? ` · ${header.rounds} ${header.rounds === 1 ? t('round') : t('rounds')}` : ''}
              </p>
            ) : null}
            <div className={exercise.group_label ? 'border-l-4 border-turquoise pl-3' : ''}>
              <p className="font-medium text-neutral-900">{exercise.exercise_name}</p>
              <p className="text-sm text-neutral-700">{planLine(exercise, t)}</p>
              {compact && hasNotes ? (
                <details className="text-sm">
                  <summary className="inline-flex min-h-11 cursor-pointer items-center font-medium text-primary">{t('How to do it')}</summary>
                  <div className="space-y-1 pb-2">{notes}</div>
                </details>
              ) : (
                notes
              )}
              <div className="mt-2">
                <ExerciseVideo src={exercise.video_url} thumbnail={exercise.thumbnail_url} name={exercise.exercise_name} />
              </div>
            </div>
            {Array.from({ length: exercise.sets }, (_, setIndex) => setIndex + 1).map((setNumber) => {
              const log = exercise.set_logs.find((item) => item.set_number === setNumber);
              return (
                <SetRow
                  key={`${exercise.id}-${setNumber}`}
                  assignmentExerciseId={exercise.id}
                  setNumber={setNumber}
                  unit={unit}
                  askRpe={exercise.ask_rpe}
                  initial={{
                    reps: log?.reps_done === null || log?.reps_done === undefined ? '' : String(log.reps_done),
                    weight: log?.weight === null || log?.weight === undefined ? '' : String(log.weight),
                    done: log?.done ?? false,
                    rpe: log?.rpe === null || log?.rpe === undefined ? '' : String(log.rpe),
                  }}
                />
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

// Today's workout with the set log, the workout streak (a week at a time), and this week's count.
export function WorkoutLogCard({
  unit,
  workouts,
  next,
  week,
  streak,
}: {
  unit: WeightUnit;
  workouts: TodayWorkout[];
  next: { workout_name: string; assigned_on: string } | null;
  week: { assigned: number; completed: number };
  streak: RunResult;
}) {
  const t = useT();
  const weekDone = week.assigned > 0 && week.completed === week.assigned;
  const run = streak.current;
  const freshStart = run === 1 && streak.best > 1 && weekDone;
  const milestone = weekDone && isMilestone(run, WEEK_MILESTONES) ? t('🏆 {0}-week streak! Your coach will love this.', run) : null;

  return (
    <section className={`${cardClass} space-y-5`} aria-labelledby="workout-log-title">
      <div className="space-y-3">
        <h2 id="workout-log-title" className={sectionTitleClass}>
          {t('Workout log')}
        </h2>
        {freshStart ? (
          <StreakChip text={t('New streak starts today 💪')} best={streak.best} bestLabel={`Best: ${streak.best} weeks`} milestone={null} />
        ) : run > 0 ? (
          <StreakChip
            text={t('💪 {0} {1} completing every workout', run, run === 1 ? t('week') : t('weeks'))}
            best={streak.best}
            bestLabel={`Best: ${streak.best} weeks`}
            milestone={milestone}
          />
        ) : null}
      </div>

      {workouts.length === 0 ? (
        <div className="space-y-2">
          <p className="font-semibold text-neutral-900">{t('Rest day 🧘')}</p>
          <p className="text-neutral-800">{t('Recovery is part of the plan.')}</p>
          <p className="text-sm text-neutral-700">
            {next ? t('Next workout: {0}', t(shortDateLabel(next.assigned_on))) : t('Your coach hasn’t scheduled your next workout yet.')}
          </p>
        </div>
      ) : (
        workouts.map((workout) => {
          const progress = workoutProgress(workout.assignment_exercises);
          return (
            <details key={workout.id} className="group rounded-lg border border-neutral-200 bg-white">
              <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
                <span className="text-lg font-semibold text-neutral-900">{workout.workout_name}</span>
                <span className="flex items-center gap-3 text-sm text-neutral-700">
                  {progress.finishedAt ? <span className="font-medium text-primary">{t('Done ✓')}</span> : null}
                  <span aria-hidden="true" className="transition group-open:rotate-180">
                    ▾
                  </span>
                </span>
              </summary>
              <div className="border-t border-neutral-200 p-4">
                <WorkoutBody unit={unit} workout={workout} compact />
              </div>
            </details>
          );
        })
      )}

      {week.assigned > 0 ? (
        <p className="border-t border-neutral-200 pt-3 text-sm text-neutral-800">
          {t('This week: {0} of {1} workouts done', week.completed, week.assigned)}
        </p>
      ) : null}
    </section>
  );
}
