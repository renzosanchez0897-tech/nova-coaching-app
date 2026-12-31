import Link from 'next/link';
import { LocalDay } from '@/components/today/local-day';
import { StreakChip } from '@/components/today/streak-chip';
import { Badge } from '@/components/ui/badge';
import { buttonClass, cardClass, linkClass, sectionTitleClass } from '@/components/styles';
import type { TodayData } from '@/lib/client-today';
import { isMilestone, WEEK_MILESTONES } from '@/lib/streaks';
import { checkInDueDate, daysBetween, nextCheckInOpens, shortDateLabel, weekProgress } from '@/lib/today';
import { useT } from '#language';

// The weekly check-in: when it is due, or that it is in, and when the next one opens. The week runs Monday to Sunday.
export function CheckinCard({ date, weekStart, checkin }: { date: string; weekStart: string; checkin: TodayData['checkin'] }) {
  const t = useT();
  const run = checkin.streak.current;
  const freshStart = run === 1 && checkin.streak.best > 1 && checkin.submitted;
  const milestone = checkin.submitted && isMilestone(run, WEEK_MILESTONES) ? t('🏆 {0}-week streak! Your coach will love this.', run) : null;
  const progress = Math.round(weekProgress(weekStart, date) * 100);

  return (
    <section className={`${cardClass} space-y-4`} aria-labelledby="checkin-card-title">
      <div className="space-y-3">
        <h2 id="checkin-card-title" className={sectionTitleClass}>
          {checkin.submitted ? t('Weekly check-in ✓') : t('Weekly check-in due')}
        </h2>
        {freshStart ? (
          <StreakChip text={t('New streak starts today 💪')} best={checkin.streak.best} bestLabel={`Best: ${checkin.streak.best} weeks`} milestone={null} />
        ) : run > 0 ? (
          <StreakChip
            text={t('📅 {0} {1} in a row', run, run === 1 ? t('check-in') : t('check-ins'))}
            best={checkin.streak.best}
            bestLabel={`Best: ${checkin.streak.best} weeks`}
            milestone={milestone}
          />
        ) : null}
      </div>

      {checkin.submitted ? (
        <div className="space-y-2 text-sm text-neutral-800">
          <p>
            {checkin.submittedAt ? (
              <>
                {t('Submitted on')} <LocalDay iso={checkin.submittedAt} />.
              </>
            ) : (
              t('Submitted this week.')
            )}
          </p>
          <p>
            {t('Next check-in: {0} (in {1} {2})', t(shortDateLabel(nextCheckInOpens(weekStart, checkin.everyWeeks))), daysBetween(date, nextCheckInOpens(weekStart, checkin.everyWeeks)), daysBetween(date, nextCheckInOpens(weekStart, checkin.everyWeeks)) === 1 ? t('day') : t('days'))}
          </p>
          <Link href={`/app/checkin?date=${date}`} className={`${linkClass} inline-flex min-h-11 items-center font-medium`}>
            {t("Edit this week's answers")}
          </Link>
        </div>
      ) : (
        <CheckinDue date={date} weekStart={weekStart} checkinDay={checkin.checkinDay} />
      )}

      <div
        role="progressbar"
        aria-label={t('How far through this check-in week')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={progress}
        className="h-1.5 w-full overflow-hidden rounded-full bg-neutral-200"
      >
        <div className="h-full rounded-full bg-primary" style={{ width: `${progress}%` }} />
      </div>
    </section>
  );
}

function CheckinDue({ date, weekStart, checkinDay }: { date: string; weekStart: string; checkinDay: string | null }) {
  const t = useT();
  const due = checkInDueDate(weekStart, checkinDay);
  const left = daysBetween(date, due);
  const leftText = left <= 0 ? t('Due today') : t('{0} {1} left', left, left === 1 ? t('day') : t('days'));
  return (
    <div className="space-y-3">
      <p className="flex flex-wrap items-center gap-2 text-sm text-neutral-800">
        {t('Due by {0}', t(shortDateLabel(due)))}
        <Badge tone={left <= 1 ? 'warn' : 'neutral'}>{t(leftText)}</Badge>
      </p>
      <Link href={`/app/checkin?date=${date}`} className={`${buttonClass} inline-flex min-h-11 items-center`}>
        {t('Start check-in')}
      </Link>
    </div>
  );
}
