import { cardClass, sectionTitleClass } from '@/components/styles';
import { EmptyState } from '@/components/ui/empty-state';
import type { SubmissionLines } from '@/lib/coach-form-reads';
import { useT } from '#language';
import { answerLine } from '@/lib/language/translate';

// The client's daily habits for the last two weeks, read-only: each logged day, from the daily habits form or the fixed
// daily log.
export function DailyLogBox({ entries }: { entries: SubmissionLines[] }) {
  const t = useT();
  return (
    <section className="space-y-3" aria-labelledby="daily-habits-title">
      <h2 id="daily-habits-title" className={sectionTitleClass}>
        {t('Daily habits')}
      </h2>
      <div className={cardClass}>
        {entries.length === 0 ? (
          <EmptyState title={t('No daily habits yet')} body={t("The client's days appear here once they log them.")} />
        ) : (
          <ul className="divide-y divide-neutral-200">
            {entries.map((entry) => (
              <li key={entry.id} className="space-y-1 py-3 text-sm text-neutral-800">
                <p className="font-semibold text-neutral-900">{entry.forDate}</p>
                {entry.lines.length === 0 ? <p>{t('Nothing answered.')}</p> : null}
                {entry.lines.map((line) => (
                  <p key={line}>{answerLine(t, line)}</p>
                ))}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
