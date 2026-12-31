import { cardClass, sectionTitleClass } from '@/components/styles';
import { weeklySets, type DayDraft } from '@/lib/workout-templates';
import { useT } from '#language';

// The working sets across the week: per workout day, the total, and the total for each muscle group. Closed by default.
export function WeeklySets({ days }: { days: DayDraft[] }) {
  const t = useT();
  const summary = weeklySets(days);
  return (
    <details className={`${cardClass} group`}>
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2">
        <span className={sectionTitleClass}>{t('Weekly sets')}</span>
        <span className="text-sm text-neutral-700">{t('{0} working sets', summary.total)}</span>
      </summary>
      <div className="mt-3 space-y-4 text-sm text-neutral-900">
        <div>
          <p className="font-medium">{t('Per day')}</p>
          {summary.perDay.length === 0 ? (
            <p className="text-neutral-700">{t('No workout days yet.')}</p>
          ) : (
            <ul className="mt-1 space-y-1">
              {summary.perDay.map((day) => (
                <li key={day.key} className="flex justify-between gap-2">
                  <span>{day.name || t('Untitled day')}</span>
                  <span>{t('{0} sets', day.sets)}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 flex justify-between gap-2 border-t border-neutral-200 pt-2 font-medium">
            <span>{t('Total for the week')}</span>
            <span>{t('{0} sets', summary.total)}</span>
          </p>
        </div>
        {summary.byMuscle.length > 0 ? (
          <div>
            <p className="font-medium">{t('By muscle group')}</p>
            <ul className="mt-1 space-y-1">
              {summary.byMuscle.map((item) => (
                <li key={item.muscle} className="flex justify-between gap-2">
                  <span>{t(item.muscle)}</span>
                  <span>{t('{0} sets', item.sets)}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </details>
  );
}
