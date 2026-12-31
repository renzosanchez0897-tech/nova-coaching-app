import Link from 'next/link';
import { SubmitFormForm } from '@/app/app/forms/[id]/submit-form';
import { CheckInSection, type ThisWeek } from '@/components/client-app/check-in/check-in-section';
import type { WizardProps } from '@/components/client-app/check-in/check-in-wizard';
import { PastCheckIns, type PastItem } from '@/components/client-app/check-in/past-check-ins';
import { StreakCard } from '@/components/client-app/check-in/streak-card';
import { TabSwitch } from '@/components/client-app/check-in/tab-switch';
import { Hero } from '@/components/client-app/hero';
import { LocalDateRedirect } from '@/components/local-date-redirect';
import { emptyCheckIn } from '@/lib/check-in-wizard';
import { cadenceSubtitle, loadCheckInSettings, loadCheckInTab, type PastCheckIn } from '@/lib/client-check-ins';
import { monthDayLabel } from '@/lib/client-home';
import { isIsoDate } from '@/lib/dates';
import { requireClient } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { getT } from '@/lib/language/server';

const focus = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand)]';

// The Check-In tab: the streak, this week's 3-step check-in (or the one already sent), and the earlier ones. `edit`
// opens an earlier check-in in the wizard while the coach has not reviewed it. A coach's own check-in form replaces the
// wizard.
export default async function CheckInPage({ searchParams }: { searchParams: Promise<{ date?: string; edit?: string }> }) {
  const t = await getT();
  const viewer = await requireClient();
  const { date, edit } = await searchParams;
  if (!date || !isIsoDate(date)) return <LocalDateRedirect path="/app/checkin" />;

  const supabase = await createClient();
  const settings = await loadCheckInSettings(supabase, viewer.clientId);
  const tab = await loadCheckInTab(supabase, viewer.clientId, date, settings);

  const hero = (
    <Hero eyebrow={t('Your coach')} title={t('Check-Ins')} subtitle={t(cadenceSubtitle(settings))}>
      <TabSwitch active="checkin" date={date} />
    </Hero>
  );

  if (tab.state === 'off' || tab.state === 'none') {
    return (
      <>
        {hero}
        <section className="client-card space-y-2 p-6 text-center">
          <p className="text-lg font-semibold text-[var(--ink)]">{tab.state === 'off' ? t('Check-ins are off for now') : t('Check-ins are not set up yet')}</p>
          <p className="text-[var(--ink-3)]">
            {tab.state === 'off' ? t('Your coach has turned off check-ins. You can still fill in your Daily Log.') : t('Ask your coach to set up your check-ins.')}
          </p>
          <Link href={`/app/daily-log?date=${date}`} className={`inline-flex min-h-11 items-center font-semibold text-[var(--brand-text)] ${focus}`}>
            {t('Open the Daily Log')}
          </Link>
        </section>
      </>
    );
  }

  if (tab.state === 'custom') {
    return (
      <>
        {hero}
        <section className="client-card space-y-4 p-5" aria-labelledby="custom-check-in-title">
          <h2 id="custom-check-in-title" className="text-xl font-bold text-[var(--ink)]">
            {t(tab.form.title)}
          </h2>
          <SubmitFormForm formId={tab.form.id} forDate={tab.weekStart} questions={tab.form.questions} initial={tab.form.initial} stepped />
        </section>
      </>
    );
  }

  const editHref = (item: PastCheckIn) => (item.reviewed ? null : `/app/checkin?date=${date}&edit=${item.date}`);
  const editing = edit && isIsoDate(edit) ? (tab.history.find((item) => item.date === edit) ?? null) : null;
  const editRefused = Boolean(edit) && (editing === null || editing.reviewed);

  const wizard: WizardProps = {
    formId: tab.formId,
    photosQuestionId: tab.questions.photos.id,
    today: date,
    mode: editing && !editing.reviewed ? { kind: 'edit', date: editing.date } : { kind: 'new' },
    initial: editing && !editing.reviewed ? editing.values : emptyCheckIn(),
    units: tab.units,
    lastWeight: tab.lastWeight,
    workouts: tab.workouts,
    symptomOptions: tab.questions.symptoms.options,
    mealPlanOptions: tab.questions.meal_plan.options,
    draftKey: `check-in-draft:${viewer.clientId}`,
  };
  const thisWeek: ThisWeek | null = tab.thisWeek
    ? { label: monthDayLabel(tab.thisWeek.date), summary: tab.thisWeek.summary, reviewed: tab.thisWeek.reviewed, editHref: `/app/checkin?date=${date}&edit=${tab.thisWeek.date}` }
    : null;
  const past: PastItem[] = tab.history.map((item) => ({
    id: item.id,
    label: monthDayLabel(item.date),
    reviewed: item.reviewed,
    summary: item.summary,
    values: item.values,
    editHref: editHref(item),
  }));

  return (
    <>
      {hero}
      <StreakCard weeks={tab.streakWeeks} />
      {editRefused ? (
        <p role="alert" className="client-card p-4 text-sm font-semibold text-[var(--bad-text)]">
          {t('That check-in can no longer be changed: your coach has reviewed it, or it was not found.')}
        </p>
      ) : null}
      {wizard.mode.kind === 'edit' ? (
        <Link href={`/app/checkin?date=${date}`} className={`inline-flex min-h-11 items-center px-1 font-semibold text-[var(--brand-text)] ${focus}`}>
          {t('‹ Back without changing it')}
        </Link>
      ) : null}
      <CheckInSection wizard={wizard} thisWeek={thisWeek} />
      <PastCheckIns items={past} units={tab.units} />
      <p className="px-1 text-sm text-[var(--ink-3)]">{t('Educational wellness tool, not medical advice.')}</p>
    </>
  );
}
