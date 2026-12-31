import { SubmitFormForm } from '@/app/app/forms/[id]/submit-form';
import { DailyLogView, type DayChip } from '@/components/client-app/check-in/daily-log-view';
import { TabSwitch } from '@/components/client-app/check-in/tab-switch';
import { Hero } from '@/components/client-app/hero';
import { LocalDateRedirect } from '@/components/local-date-redirect';
import { cadenceSubtitle, loadCheckInSettings } from '@/lib/client-check-ins';
import { loadDailyTab } from '@/lib/client-daily-log';
import { monthDayLabel } from '@/lib/client-home';
import { addDays, isIsoDate } from '@/lib/dates';
import { requireClient } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { getT } from '@/lib/language/server';

// The days a client can still log or change: today and the two before it.
const EDITABLE_DAYS = 3;

// The Daily Log under the Check-In tab. `date` is the client's own today; `day` is the day shown, today by default.
// A coach's own daily form replaces the trackers.
export default async function DailyLogPage({ searchParams }: { searchParams: Promise<{ date?: string; day?: string }> }) {
  const t = await getT();
  const viewer = await requireClient();
  const { date, day: dayParam } = await searchParams;
  if (!date || !isIsoDate(date)) return <LocalDateRedirect path="/app/daily-log" />;
  const day = dayParam && isIsoDate(dayParam) && dayParam <= date ? dayParam : date;

  const supabase = await createClient();
  const settings = await loadCheckInSettings(supabase, viewer.clientId);
  const tab = await loadDailyTab(supabase, viewer.clientId, day, settings, date);

  const chips: DayChip[] = Array.from({ length: EDITABLE_DAYS }, (_, index) => {
    const chipDate = addDays(date, -index);
    return { date: chipDate, label: index === 0 ? t('Today') : index === 1 ? t('Yesterday') : monthDayLabel(chipDate) };
  });

  return (
    <>
      <Hero eyebrow={t('Your coach')} title={t('Check-Ins')} subtitle={t(cadenceSubtitle(settings))}>
        <TabSwitch active="daily" date={date} />
      </Hero>

      {tab.state === 'none' ? (
        <section className="client-card p-6 text-center">
          <p className="text-lg font-semibold text-[var(--ink)]">{t('The Daily Log is not set up yet')}</p>
          <p className="mt-1 text-[var(--ink-3)]">{t('Ask your coach to set it up.')}</p>
        </section>
      ) : tab.state === 'custom' ? (
        <section className="client-card space-y-4 p-5" aria-labelledby="custom-daily-title">
          <h2 id="custom-daily-title" className="text-xl font-bold text-[var(--ink)]">
            {t(tab.form.title)}
          </h2>
          <SubmitFormForm formId={tab.form.id} forDate={day} questions={tab.form.questions} initial={tab.form.initial} />
        </section>
      ) : (
        <DailyLogView
          key={day}
          formId={tab.formId}
          date={day}
          today={date}
          chips={chips}
          unit={tab.unit}
          trackers={tab.trackers}
          initial={tab.values}
          sent={tab.sent}
          editable={day >= addDays(date, -(EDITABLE_DAYS - 1))}
          history={tab.history.map((entry) => ({ ...entry, label: monthDayLabel(entry.date) }))}
          workouts={tab.workouts}
          mealPlanOptions={tab.questions.meal_plan.options}
          meals={tab.meals}
          supplements={tab.supplements}
          habits={tab.habits}
        />
      )}

      <p className="px-1 text-sm text-[var(--ink-3)]">{t('Educational wellness tool, not medical advice.')}</p>
    </>
  );
}
