import Link from 'next/link';
import { buttonClass, linkClass, sectionTitleClass } from '@/components/styles';
import { SingleWorkoutRow } from './single-workout-row';
import { AssignDialog } from '@/components/workout-template/assign-dialog';
import { TemplateCard, type TemplateSummary } from '@/components/workout-template/template-card';
import { localIsoDate } from '@/lib/dates';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { loadRoster } from '@/lib/workout-template-data';
import { getT } from '@/lib/language/server';

// The Workouts tab: the programs (several days each, built in the builder), then the older workouts without days.
export default async function WorkoutsPage({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  const t = await getT();
  await requireCoach();
  const { saved } = await searchParams;
  const today = localIsoDate();
  const supabase = await createClient();

  const [workoutsResult, templatesResult, daysResult, roster] = await Promise.all([
    supabase.from('workouts').select('id, name, updated_at').order('name'),
    supabase.from('workout_templates').select('id, name, updated_at').order('updated_at', { ascending: false }),
    supabase.from('template_days').select('id, template_id, position, name, kind').order('position'),
    loadRoster(supabase),
  ]);
  if (workoutsResult.error) throw workoutsResult.error;
  if (templatesResult.error) throw templatesResult.error;
  if (daysResult.error) throw daysResult.error;

  const workouts = (workoutsResult.data ?? []) as { id: string; name: string; updated_at: string }[];
  const days = (daysResult.data ?? []) as { id: string; template_id: string; position: number; name: string; kind: 'workout' | 'rest' }[];
  const programs: TemplateSummary[] = ((templatesResult.data ?? []) as { id: string; name: string; updated_at: string }[]).map((row) => {
    const own = days.filter((day) => day.template_id === row.id);
    return {
      id: row.id,
      name: row.name,
      updatedAt: row.updated_at,
      dayCount: own.length,
      days: own.filter((day) => day.kind === 'workout').map((day) => ({ position: day.position, name: day.name })),
    };
  });
  const savedProgram = saved ? programs.find((program) => program.id === saved) : undefined;

  return (
    <div className="space-y-8">
      <section className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold text-neutral-900">{t('Workouts')}</h1>
        <div className="flex flex-wrap gap-2">
          <Link href="/coach/templates/new" className={buttonClass}>
            {t('+ New workout program')}
          </Link>
        </div>
      </section>

      {savedProgram ? (
        <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary bg-primary-soft p-4">
          <p className="font-medium text-neutral-900">{t('Program saved.')}</p>
          <AssignDialog
            templateId={savedProgram.id}
            templateName={savedProgram.name}
            days={savedProgram.days}
            roster={roster}
            today={today}
            instance="saved"
          />
        </div>
      ) : null}

      <section className="space-y-6" aria-labelledby="programs-title">
        <div className="space-y-3">
          <h2 id="programs-title" className={sectionTitleClass}>
            {t('Workout programs')}
          </h2>
          <p className="text-sm text-neutral-700">{t('Several days each, with their own exercises. Assign a program to a client on a weekday.')}</p>
          {programs.length === 0 ? (
            <p className="text-neutral-700">{t('No programs yet. Build one with its days and exercises, then assign it to a client.')}</p>
          ) : (
            <ul className="grid gap-4 sm:grid-cols-2">
              {programs.map((program) => (
                <TemplateCard key={program.id} template={program} roster={roster} today={today} highlighted={program.id === saved} />
              ))}
            </ul>
          )}
        </div>

        {workouts.length > 0 ? (
          <div className="space-y-3">
            <h3 className="text-base font-semibold text-neutral-900">{t('Older workouts')}</h3>
            <p className="text-sm text-neutral-700">
              {t('Workouts without days. Assign one on a date. ')}
              <Link href="/coach/templates" className={linkClass}>
                {t('All templates')}
              </Link>
            </p>
            <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200 bg-white">
              {workouts.map((workout) => (
                <SingleWorkoutRow key={workout.id} id={workout.id} name={workout.name} updatedAt={workout.updated_at} />
              ))}
            </ul>
          </div>
        ) : null}
      </section>
    </div>
  );
}
