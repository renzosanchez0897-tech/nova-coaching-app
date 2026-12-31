'use client';

import { useActionState, useEffect, useState } from 'react';
import { useAppRouter } from '@/components/client-view/client-view-context';
import { saveDailySteps } from '@/app/_actions/steps';
import { formatSteps, goalPercent } from '@/lib/steps';
import { weekdayOf } from '@/lib/client-home';
import { BottomSheet } from './bottom-sheet';
import { Icon } from './icons';
import { useT } from '#language';

// Steps: today's total and the last seven days as dots, each filled by that day's steps against the goal, with today
// ringed. Steps are typed in for now; a health connection needs the native app (see docs/client-app/review-and-plan.md).
export function StepsCard({
  date,
  goal,
  today,
  days,
}: {
  date: string;
  goal: number;
  today: number | null;
  days: { date: string; steps: number | null }[];
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <section className="client-card p-5" aria-labelledby="home-steps-title">
      <div className="flex items-center gap-4">
        <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[var(--brand-tint)] text-[var(--brand-text)]">
          <Icon name="footprints" size={26} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="home-steps-title" className="text-[15px] text-[var(--ink-2)]">
            {t('Steps')}
          </h2>
          <p className="text-[17px] font-semibold leading-snug text-[var(--ink)]">
            {today === null ? t('See your steps here every day') : t('{0} of {1} today', formatSteps(today, t.locale), formatSteps(goal, t.locale))}
          </p>
        </div>
        <button
          type="button"
          data-view-ok
          onClick={() => setOpen(true)}
          className="flex min-h-11 shrink-0 items-center gap-1 rounded-full bg-[var(--brand)] px-5 text-[15px] font-bold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand)]"
        >
          {today === null ? t('Log') : t('Edit')}
          <Icon name="chevronRight" size={16} />
        </button>
      </div>
      <ol className="mt-5 grid grid-cols-7 gap-1 border-t border-[var(--card-line)] pt-4" aria-label={t('Steps for the last seven days')}>
        {days.map((day) => {
          const percent = day.steps === null ? 0 : goalPercent(day.steps, goal);
          const isToday = day.date === date;
          return (
            <li key={day.date} className="flex justify-center">
              <span
                className={`relative flex h-10 w-10 items-center justify-center rounded-full text-[13px] font-semibold ${
                  isToday ? 'text-[var(--brand-text)] ring-2 ring-[var(--brand)] ring-offset-2 ring-offset-[var(--card)]' : 'text-[var(--ink-3)]'
                }`}
                style={{
                  background:
                    percent > 0
                      ? `conic-gradient(var(--brand) ${percent * 3.6}deg, var(--brand-tint) 0deg)`
                      : 'transparent',
                  border: percent > 0 ? 'none' : '2px dotted var(--track)',
                }}
                title={day.steps === null ? t('No steps logged') : t('{0} steps', formatSteps(day.steps, t.locale))}
              >
                <span className={`relative flex h-7 w-7 items-center justify-center rounded-full ${percent > 0 ? 'bg-[var(--card)]' : ''}`}>
                  {t(weekdayOf(day.date)).charAt(0).toUpperCase()}
                </span>
                <span className="sr-only">
                  {day.date}: {day.steps === null ? t('no steps logged') : t('{0} steps, {1}% of goal', formatSteps(day.steps, t.locale), percent)}
                </span>
              </span>
            </li>
          );
        })}
      </ol>
      <BottomSheet open={open} onClose={() => setOpen(false)} title={t("Today's steps")} eyebrow={t('Steps')}>
        {open ? <StepsEntry date={date} today={today} onSaved={() => setOpen(false)} /> : null}
      </BottomSheet>
    </section>
  );
}

function StepsEntry({ date, today, onSaved }: { date: string; today: number | null; onSaved: () => void }) {
  const t = useT();
  const router = useAppRouter();
  const [state, formAction, pending] = useActionState(saveDailySteps, null);
  useEffect(() => {
    if (state?.message) {
      router.refresh();
      onSaved();
    }
  }, [state, router, onSaved]);
  const error = state?.fieldErrors?.steps ?? state?.error;
  return (
    <form action={formAction} className="space-y-4" noValidate>
      <input type="hidden" name="date" value={date} />
      <label htmlFor="home-steps" className="block text-sm font-semibold text-[var(--ink)]">
        {t('Steps today')}
      </label>
      <input
        id="home-steps"
        name="steps"
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        maxLength={6}
        autoFocus
        defaultValue={state?.values?.steps ?? (today === null ? '' : String(today))}
        aria-describedby="home-steps-hint"
        aria-invalid={error ? true : undefined}
        className="min-h-12 w-full rounded-2xl border px-4 text-lg"
      />
      <p id="home-steps-hint" className={`text-sm ${error ? 'text-[var(--bad-text)]' : 'text-[var(--ink-3)]'}`} role={error ? 'alert' : undefined}>
        {t.maybe(error) ?? t('A whole number, from 0 to 100,000.')}
      </p>
      <button
        type="submit"
        disabled={pending}
        className="bg-primary flex min-h-12 w-full items-center justify-center rounded-full text-base font-bold text-white disabled:opacity-60"
      >
        {pending ? t('Saving...') : t('Save steps')}
      </button>
    </form>
  );
}
