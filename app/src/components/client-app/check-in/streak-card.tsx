import { Icon } from '../icons';
import { useT } from '#language';

export const weeksText = (weeks: number) => `${weeks} ${weeks === 1 ? 'Week' : 'Weeks'}`;

// "CHECK-IN STREAK · 6 Weeks": check-ins in a row, counted in weeks.
export function StreakCard({ weeks }: { weeks: number }) {
  const t = useT();
  return (
    <section className="client-card flex items-center gap-4 p-4" aria-label={t('Check-in streak')}>
      <span aria-hidden="true" className="client-tile-amber flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl">
        <Icon name="flame" size={24} />
      </span>
      <div className="min-w-0">
        <p className="client-label">{t('Check-in streak')}</p>
        <p className="text-2xl font-bold text-[var(--ink)]">{t(weeksText(weeks))}</p>
      </div>
      <p className="ml-auto max-w-[9rem] text-right text-sm text-[var(--ink-3)]">
        {weeks === 0 ? t('Send a check-in to start one.') : t('In a row, with a check-in.')}
      </p>
    </section>
  );
}
