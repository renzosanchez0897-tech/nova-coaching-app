'use client';

import Link from 'next/link';
import { useSyncExternalStore } from 'react';
import { Badge, type BadgeTone } from '@/components/ui/badge';
import { weekdayOf } from '@/lib/client-home';
import { localIsoDate } from '@/lib/dates';
import { trainingWeeks, weekLabel, workoutNote, type TrainingWeek, type WeekWorkout, type WorkoutNote } from '@/lib/training-weeks';
import { useT } from '#language';

const subscribeToNothing = () => () => {};

const NOTE_TONE: Record<NonNullable<WorkoutNote>['kind'], BadgeTone> = { done: 'good', partial: 'accent', missed: 'warn' };
const listClass = 'divide-y divide-neutral-200 overflow-hidden rounded-lg border border-neutral-200 bg-white';
const focus = 'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary';

// The client's assigned workouts, a week at a time: this week open, the other weeks closed until the coach opens one.
// "Today" is the coach's device date. The server cannot know it, so the first render uses the server's date.
export function TrainingWeeksView({ clientId, workouts, serverToday }: { clientId: string; workouts: WeekWorkout[]; serverToday: string }) {
  const t = useT();
  const today = useSyncExternalStore(subscribeToNothing, () => localIsoDate(), () => serverToday);
  const { current, upcoming, earlier } = trainingWeeks(workouts, today);

  return (
    <div className="space-y-5">
      <section className="space-y-2" aria-labelledby="this-week-title">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 id="this-week-title" className="font-medium text-neutral-900">
            {t('This week')} <span className="font-normal text-neutral-600">· {t(weekLabel(current.start, today))}</span>
          </h3>
          {current.workouts.length > 0 ? <p className="text-sm text-neutral-700">{t(doneCount(current))}</p> : null}
        </div>
        {current.workouts.length > 0 ? (
          <div className={listClass}>
            <WorkoutRows clientId={clientId} workouts={current.workouts} today={today} />
          </div>
        ) : (
          <p className="text-sm text-neutral-700">{t('No workouts this week.')}</p>
        )}
      </section>

      <WeekList clientId={clientId} title={t('Coming up')} weeks={upcoming} today={today} summary={workoutCount} />
      <WeekList clientId={clientId} title={t('Earlier weeks')} weeks={earlier} today={today} summary={doneCount} />
    </div>
  );
}

const workoutCount = (week: TrainingWeek) => `${week.workouts.length} ${week.workouts.length === 1 ? 'workout' : 'workouts'}`;
const doneCount = (week: TrainingWeek) => `${week.finished} of ${week.workouts.length} done`;

function WeekList({ clientId, title, weeks, today, summary }: { clientId: string; title: string; weeks: TrainingWeek[]; today: string; summary: (week: TrainingWeek) => string }) {
  const t = useT();
  if (weeks.length === 0) return null;
  return (
    <section className="space-y-2" aria-label={title}>
      <h3 className="font-medium text-neutral-900">{title}</h3>
      <div className={listClass}>
        {weeks.map((week) => (
          <details key={week.start} className="group">
            <summary className={`flex min-h-12 cursor-pointer list-none items-center gap-3 px-4 py-2 hover:bg-neutral-50 [&::-webkit-details-marker]:hidden ${focus}`}>
              <svg aria-hidden="true" viewBox="0 0 16 16" className="h-4 w-4 shrink-0 text-neutral-600 transition-transform group-open:rotate-90">
                <path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span className="flex-1 text-neutral-900">{t(weekLabel(week.start, today))}</span>
              <span className="text-sm text-neutral-700">{t(summary(week))}</span>
            </summary>
            <div className="border-t border-neutral-200">
              <WorkoutRows clientId={clientId} workouts={week.workouts} today={today} />
            </div>
          </details>
        ))}
      </div>
    </section>
  );
}

// One workout per row: the day, the workout, and how it went. The whole row opens the workout.
function WorkoutRows({ clientId, workouts, today }: { clientId: string; workouts: WeekWorkout[]; today: string }) {
  const t = useT();
  return (
    <ul className="divide-y divide-neutral-200">
      {workouts.map((workout) => {
        const note = workoutNote(workout, today);
        const isToday = workout.date === today;
        return (
          <li key={workout.id}>
            <Link
              href={`/coach/clients/${clientId}/assignments/${workout.id}`}
              className={`flex min-h-12 items-center gap-4 px-4 py-2 hover:bg-neutral-50 ${isToday ? 'bg-primary-soft' : ''} ${focus}`}
            >
              <span className={`w-14 shrink-0 text-sm tabular-nums ${isToday ? 'font-semibold text-primary' : 'text-neutral-600'}`}>
                {isToday ? t('Today') : `${t(weekdayOf(workout.date)).slice(0, 3)} ${Number(workout.date.slice(8))}`}
              </span>
              <span className="min-w-0 flex-1 truncate font-medium text-neutral-900">{workout.name}</span>
              {note ? <Badge tone={NOTE_TONE[note.kind]}>{t(note.label)}</Badge> : null}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
