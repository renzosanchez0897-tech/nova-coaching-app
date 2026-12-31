import Link from 'next/link';
import type { ReactNode } from 'react';
import { Hero } from '@/components/client-app/hero';
import { Icon, type IconName } from '@/components/client-app/icons';
import { TabSkeleton } from '@/components/client-app/skeleton';
import { LocalDateRedirect } from '@/components/local-date-redirect';
import { addDays, isIsoDate } from '@/lib/dates';
import { requireClient } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { workoutProgress, type ExerciseLogs } from '@/lib/today';
import { getT } from '@/lib/language/server';

export async function generateMetadata() {
  const t = await getT();
  return { title: t('Plans') };
}

const focus = 'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--brand)]';

function PlanRow({ href, icon, title, sub, right }: { href: string; icon: IconName; title: string; sub: string; right?: ReactNode }) {
  return (
    <li>
      <Link href={href} className={`flex min-h-[4.5rem] items-center gap-4 px-5 py-3 hover:bg-[var(--brand-tint)] ${focus}`}>
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[var(--brand-tint)] text-[var(--brand-text)]">
          <Icon name={icon} size={22} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold text-[var(--ink)]">{title}</span>
          <span className="block text-sm text-[var(--ink-3)]">{sub}</span>
        </span>
        {right}
        <Icon name="chevronRight" size={18} className="text-[var(--ink-3)]" />
      </Link>
    </li>
  );
}

// My Plans: what to do right now (today's workout and the meal plan in use) and every plan from the coach. Start opens
// today's workout in the full-screen logger; the Training row opens the training plan.
export default async function PlansPage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const t = await getT();
  await requireClient();
  const { date } = await searchParams;
  if (!date || !isIsoDate(date)) return <LocalDateRedirect path="/app/plans" fallback={<TabSkeleton cards={[200, 240]} />} />;

  const supabase = await createClient();
  const activeOn = (query: ReturnType<typeof supabase.from>) =>
    query.select('id', { count: 'exact', head: true }).lte('starts_on', date).or(`ends_on.is.null,ends_on.gte.${date}`);
  const [todayResult, upcomingResult, planResult, supplementsResult, habitsResult] = await Promise.all([
    supabase
      .from('assignments')
      .select('id, workout_name, program_name, assignment_exercises(sets, set_logs(set_number, done))')
      .eq('assigned_on', date)
      .order('workout_name'),
    supabase.from('assignments').select('id, program_name').gte('assigned_on', date).lte('assigned_on', addDays(date, 27)),
    supabase.from('nutrition_plans').select('id, kcal_target').is('ended_at', null).maybeSingle(),
    activeOn(supabase.from('supplement_assignments')),
    activeOn(supabase.from('habit_assignments')),
  ]);
  for (const result of [todayResult, upcomingResult, planResult, supplementsResult, habitsResult]) {
    if (result.error) throw result.error;
  }
  const plan = planResult.data as { id: string; kcal_target: number } | null;
  let mealCount = 0;
  if (plan) {
    // The main menu's meals only, as the plan's meal count has always meant.
    const { count, error } = await supabase
      .from('nutrition_meals')
      .select('id', { count: 'exact', head: true })
      .eq('plan_id', plan.id)
      .eq('menu_position', 0);
    if (error) throw error;
    mealCount = count ?? 0;
  }

  const today = ((todayResult.data ?? []) as unknown as { id: string; workout_name: string; program_name: string | null; assignment_exercises: ExerciseLogs[] }[]).map(
    (workout) => ({ ...workout, sets: workoutProgress(workout.assignment_exercises) }),
  );
  const upcoming = (upcomingResult.data ?? []) as { id: string; program_name: string | null }[];
  const programName = today.find((workout) => workout.program_name)?.program_name ?? upcoming.find((row) => row.program_name)?.program_name ?? t('Your training');
  const inProgress = today.filter((workout) => workout.sets.done > 0 && workout.sets.done < workout.sets.total).length;
  const supplements = supplementsResult.count ?? 0;
  const habits = habitsResult.count ?? 0;
  const planCount = (upcoming.length > 0 ? 1 : 0) + (plan ? 1 : 0) + (supplements > 0 ? 1 : 0) + (habits > 0 ? 1 : 0);
  // Start goes to the first of today's workouts that is not finished (the one in progress first).
  const startWorkout =
    today.find((workout) => workout.sets.done > 0 && workout.sets.done < workout.sets.total) ?? today.find((workout) => workout.sets.done < workout.sets.total) ?? null;
  const startHref = startWorkout ? `/app/workouts/${startWorkout.id}/log?date=${date}` : `/app/workouts?date=${date}`;

  return (
    <>
      <Hero eyebrow={t('From your coach')} title={t('My Plans')} subtitle={t('{0} {1} from your coach', planCount, planCount === 1 ? t('plan') : t('plans'))} />

      <section aria-labelledby="right-now-title" className="client-card space-y-4 p-5">
        <h2 id="right-now-title" className="client-label">
          {t('Right now')}
        </h2>
        {upcoming.length > 0 ? (
          <div className="space-y-4">
            <div className="flex items-center gap-4">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[var(--brand-tint)] text-[var(--brand-text)]">
                <Icon name="dumbbell" size={22} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-bold text-[var(--ink)]">{programName}</p>
                <p className="text-sm text-[var(--ink-3)]">
                  {t('{0} {1} in the next 4 weeks', upcoming.length, upcoming.length === 1 ? t('workout') : t('workouts'))}
                </p>
              </div>
            </div>
            {inProgress > 0 ? (
              <p className="inline-flex items-center gap-2 rounded-full bg-[color-mix(in_srgb,var(--good)_14%,var(--card))] px-3 py-1 text-sm font-semibold text-[var(--good)]">
                <span aria-hidden="true" className="h-2 w-2 rounded-full bg-[var(--good)]" />
                {t('{0} {1} in progress', inProgress, inProgress === 1 ? t('workout') : t('workouts'))}
              </p>
            ) : null}
            <Link
              href={startHref}
              className="bg-primary flex min-h-12 w-full items-center justify-center gap-2 rounded-full font-bold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand)]"
            >
              {inProgress > 0 ? t('Resume your workout') : startWorkout ? t('Start a workout') : t('See your workouts')}
              <span aria-hidden="true">▶</span>
            </Link>
          </div>
        ) : (
          <p className="text-[var(--ink-3)]">{t('No workouts assigned in the next 4 weeks.')}</p>
        )}
        {plan ? (
          <ul className="-mx-5 border-t border-[var(--card-line)]">
            <PlanRow
              href={`/app/diet?date=${date}`}
              icon="utensils"
              title={t('Meal plan')}
              sub={t('{0} kcal a day', plan.kcal_target.toLocaleString(t.locale))}
            />
          </ul>
        ) : null}
      </section>

      <section aria-labelledby="all-plans-title" className="space-y-3">
        <h2 id="all-plans-title" className="client-label px-1">
          {t('All your plans')}
        </h2>
        <ul className="client-card divide-y divide-[var(--card-line)] overflow-hidden">
          <PlanRow
            href={`/app/workouts?date=${date}`}
            icon="dumbbell"
            title={t('Training')}
            sub={upcoming.length > 0 ? t('1 plan · {0} workouts ahead{1}', upcoming.length, inProgress > 0 ? t(' · {0} in progress', inProgress) : '') : t('Nothing assigned yet')}
          />
          <PlanRow
            href={`/app/diet?date=${date}`}
            icon="utensils"
            title={t('Meal plan')}
            sub={plan ? `${mealCount} ${mealCount === 1 ? t('meal') : t('meals')} · ${plan.kcal_target.toLocaleString(t.locale)} kcal` : t('Nothing assigned yet')}
          />
          {supplements > 0 ? (
            <PlanRow
              href={`/app/daily-log?date=${date}`}
              icon="flame"
              title={t('Supplements')}
              sub={t('{0} {1} · tick them in your daily log', supplements, supplements === 1 ? t('item') : t('items'))}
            />
          ) : null}
          {habits > 0 ? (
            <PlanRow href={`/app/daily-log?date=${date}`} icon="check" title={t('Habits')} sub={t('{0} {1} · tick them in your daily log', habits, habits === 1 ? t('habit') : t('habits'))} />
          ) : null}
          <PlanRow href={`/app/today?date=${date}`} icon="list" title={t("Today's log")} sub={t('Sets and cardio for today')} />
        </ul>
      </section>
    </>
  );
}
