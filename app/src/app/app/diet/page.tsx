import Link from 'next/link';
import { Hero } from '@/components/client-app/hero';
import { Icon } from '@/components/client-app/icons';
import { InstructionsCard } from '@/components/client-app/instructions-card';
import { MealPlanView } from '@/components/client-app/meal-plan-view';
import { TabSkeleton } from '@/components/client-app/skeleton';
import { LocalDateRedirect } from '@/components/local-date-redirect';
import { monthDayLabel } from '@/lib/client-home';
import { loadMealPlanDay } from '@/lib/client-meal-plan';
import { addDays, isIsoDate } from '@/lib/dates';
import { targetSummary } from '@/lib/nutrition-targets';
import { requireClient } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { getT } from '@/lib/language/server';

export async function generateMetadata() {
  const t = await getT();
  return { title: t('Meal plan') };
}

const focus = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';

// The meal plan (client app phase 3): the coach's instructions, each meal with its foods to tick as eaten, and the day's
// total. A meal counts as eaten on Home and in the Daily Log once all its foods are ticked. A plan with more than one menu
// (the coach's "Training days" and "Rest days", say) shows a switch; the menu on show is named in the link (?menu=).
export default async function MealPlanPage({ searchParams }: { searchParams: Promise<{ date?: string; menu?: string }> }) {
  const t = await getT();
  const viewer = await requireClient();
  const { date, menu } = await searchParams;
  if (!date || !isIsoDate(date)) return <LocalDateRedirect path="/app/diet" fallback={<TabSkeleton cards={[160, 320]} />} />;

  const supabase = await createClient();
  const day = await loadMealPlanDay(supabase, viewer.clientId, date);
  const { current, target: coachTarget, latestTarget, planName, instructions, updatedOn, menus, ticked, editable } = day;
  const dayLabel = new Date(`${date}T00:00:00Z`).toLocaleDateString(t.locale, { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' });

  // The menu on show is the one the link names. A menu that is not in the plan shows the main menu.
  const shown = current === 'app_plan' ? (menus.find((item) => String(item.position) === menu) ?? menus[0] ?? null) : null;
  const target = shown ? shown.target : coachTarget;
  const meals = shown?.meals ?? [];
  const menuQuery = shown && shown.position > 0 ? `&menu=${shown.position}` : '';

  const subtitle =
    current === 'app_plan'
      ? `${meals.length} ${meals.length === 1 ? t('meal') : t('meals')}${updatedOn ? t(' · updated {0}', t(monthDayLabel(updatedOn))) : ''}`
      : current === 'coach_history'
        ? t('Daily targets from your coach')
        : t('Your coach has not set a meal plan yet');

  return (
    <>
      <Hero eyebrow={t('Meal plan · from your coach')} title={planName ?? t('Meal plan')} subtitle={subtitle}>
        <div className="space-y-4">
          {menus.length > 1 ? (
            <nav aria-label={t('Menus')} className="flex flex-wrap gap-2">
              {menus.map((item) => {
                const on = item.position === shown?.position;
                return (
                  <Link
                    key={item.position}
                    href={`/app/diet?date=${date}${item.position > 0 ? `&menu=${item.position}` : ''}`}
                    aria-current={on ? 'page' : undefined}
                    className={`rounded-full px-3 py-1 text-sm font-semibold ${on ? 'bg-white text-neutral-900' : 'bg-white/15 text-white'} ${focus}`}
                  >
                    {item.name}
                  </Link>
                );
              })}
            </nav>
          ) : null}
          {target ? (
            <ul aria-label={t('Daily targets')} className="flex flex-wrap gap-2">
              {[
                `${Math.round(target.kcal).toLocaleString(t.locale)} kcal`,
                t('{0} g protein', Math.round(target.protein_g)),
                t('{0} g carbs', Math.round(target.carbs_g)),
                t('{0} g fat', Math.round(target.fat_g)),
              ].map((pill) => (
                <li key={pill} className="rounded-full bg-white/15 px-3 py-1 text-sm font-semibold text-white">
                  {pill}
                </li>
              ))}
            </ul>
          ) : null}
          <nav aria-label={t('Change day')} className="flex items-center gap-2">
            <Link
              href={`/app/diet?date=${addDays(date, -1)}${menuQuery}`}
              aria-label={t('Previous day')}
              className={`flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white ${focus}`}
            >
              <Icon name="chevronRight" size={18} className="rotate-180" />
            </Link>
            <p className="min-w-0 flex-1 text-center font-semibold text-white" aria-live="polite">
              {dayLabel}
            </p>
            <Link
              href={`/app/diet?date=${addDays(date, 1)}${menuQuery}`}
              aria-label={t('Next day')}
              className={`flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white ${focus}`}
            >
              <Icon name="chevronRight" size={18} />
            </Link>
          </nav>
        </div>
      </Hero>

      {instructions ? <InstructionsCard text={instructions} /> : null}

      {current === 'app_plan' && meals.length > 0 ? (
        <MealPlanView key={`${date}-${shown?.position ?? 0}`} date={date} meals={meals} ticked={ticked} editable={editable} />
      ) : current === 'app_plan' ? (
        <section className="client-card p-6 text-center">
          <p className="text-lg font-semibold text-[var(--ink)]">{t('No meals yet')}</p>
          <p className="mt-1 text-[var(--ink-3)]">{t("Your coach hasn't added meals to this plan yet.")}</p>
        </section>
      ) : current === 'coach_history' && latestTarget ? (
        <section className="client-card space-y-1 p-5">
          <p className="client-label">{t('Your daily targets')}</p>
          <p className="text-[var(--ink-2)]">{t(targetSummary(latestTarget))}</p>
          <p className="text-sm text-[var(--ink-3)]">{t("Your coach hasn't added meals yet.")}</p>
        </section>
      ) : (
        <section className="client-card p-6 text-center">
          <p className="text-lg font-semibold text-[var(--ink)]">{t('No meal plan yet')}</p>
          <p className="mt-1 text-[var(--ink-3)]">{t('Your coach will add one here.')}</p>
        </section>
      )}

      <p className="pt-2 text-center text-xs text-[var(--ink-3)]">{t('Educational wellness tool, not medical advice.')}</p>
    </>
  );
}
