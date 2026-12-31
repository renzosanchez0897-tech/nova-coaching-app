import { EveningNudge } from '@/components/today/evening-nudge';
import { StepsForm } from '@/components/today/steps-form';
import { StepsWeekChart } from '@/components/today/steps-week-chart';
import { StreakChip } from '@/components/today/streak-chip';
import { cardClass, sectionTitleClass } from '@/components/styles';
import { isMilestone, DAY_MILESTONES } from '@/lib/streaks';
import { formatSteps, goalPercent, stepsLeft } from '@/lib/steps';
import type { TodayData } from '@/lib/client-today';
import { useT } from '#language';

const RING_RADIUS = 50;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

// Today's steps against the goal, the streak, the week, and the form to save the day's total. Yesterday can be added
// from the same card.
export function StepsCard({ date, yesterday, steps }: { date: string; yesterday: string; steps: TodayData['steps'] }) {
  const t = useT();
  const percent = steps.today === null ? 0 : goalPercent(steps.today, steps.goal);
  const left = stepsLeft(steps.today ?? 0, steps.goal);
  const run = steps.streak.current;
  const freshStart = run === 1 && steps.streak.best > 1 && steps.reachedToday;
  const milestone =
    steps.reachedToday && isMilestone(run, DAY_MILESTONES) ? t('🏆 {0}-day streak! Your coach will love this.', run) : null;
  const average = steps.average;

  return (
    <section className={`${cardClass} space-y-5`} aria-labelledby="steps-title">
      <div className="space-y-3">
        <h2 id="steps-title" className={sectionTitleClass}>
          {t('Steps')}
        </h2>
        {freshStart ? (
          <StreakChip text={t('New streak starts today 💪')} best={steps.streak.best} bestLabel={`Best: ${steps.streak.best} days`} milestone={null} />
        ) : run > 0 ? (
          <StreakChip
            text={t('🔥 {0} {1} in a row hitting your step goal', run, run === 1 ? t('day') : t('days'))}
            best={steps.streak.best}
            bestLabel={`Best: ${steps.streak.best} days`}
            milestone={milestone}
          />
        ) : null}
      </div>

      <div className="flex items-center gap-4">
        <svg role="img" aria-label={t('{0}% of your step goal', percent)} viewBox="0 0 120 120" className="h-16 w-16 shrink-0 -rotate-90">
          <circle cx="60" cy="60" r={RING_RADIUS} fill="none" strokeWidth="10" className="stroke-neutral-200" />
          <circle
            cx="60"
            cy="60"
            r={RING_RADIUS}
            fill="none"
            strokeWidth="10"
            strokeLinecap="round"
            strokeDasharray={`${(RING_LENGTH * percent) / 100} ${RING_LENGTH}`}
            className="stroke-primary"
          />
        </svg>
        <div className="space-y-1">
          <p className="text-2xl font-semibold text-neutral-900">{steps.today === null ? '0' : formatSteps(steps.today, t.locale)}</p>
          <p className="text-sm text-neutral-700">{t('of {0} steps', formatSteps(steps.goal, t.locale))}</p>
          {steps.reachedToday ? <p className="font-medium text-primary">{t('Goal reached! 🎉')}</p> : null}
        </div>
      </div>

      {steps.today === null ? (
        <p className="text-sm text-neutral-700">{t("No steps logged today yet. Check your phone's Health app and add your total.")}</p>
      ) : null}

      <EveningNudge stepsLeft={left} streakDays={run} />

      <StepsForm id="steps-today" date={date} label={t("Enter today's total from your phone")} defaultValue={steps.today} />

      <details className="rounded-md border border-neutral-200 px-3 py-2">
        <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-medium text-primary">
          {t("Forgot yesterday? Add yesterday's steps")}
        </summary>
        <div className="pt-3">
          <StepsForm id="steps-yesterday" date={yesterday} label={t("Yesterday's total")} defaultValue={steps.yesterday} />
        </div>
      </details>

      <div className="space-y-2">
        <p className="text-sm font-medium text-neutral-900">{t('This week')}</p>
        <StepsWeekChart week={steps.week} goal={steps.goal} today={date} />
        <p className="text-sm text-neutral-800">
          {average === null ? t('Weekly average: nothing logged this week yet') : t('Weekly average: {0} steps', formatSteps(average, t.locale))}
        </p>
      </div>
    </section>
  );
}
