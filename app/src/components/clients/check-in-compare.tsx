import { buttonClass, cardClass, inputClass, sectionTitleClass } from '@/components/styles';
import type { CompareView } from '@/lib/checkin-compare';
import { useT } from '#language';

// Two weekly check-ins side by side. The form reloads this page with both weeks in the address, so the view can be linked.
export function CheckInCompare({ clientId, weeks, view }: { clientId: string; weeks: string[]; view: CompareView }) {
  const t = useT();
  return (
    <section className="space-y-3" aria-labelledby="compare-title">
      <h2 id="compare-title" className={sectionTitleClass}>
        {t('Compare two check-ins')}
      </h2>
      <div className={`${cardClass} space-y-4`}>
        {weeks.length < 2 ? null : (
          <form method="get" action={`/coach/clients/${clientId}/check-ins`} className="flex flex-wrap items-end gap-3">
            <label className="space-y-1 text-sm font-medium text-neutral-900">
              {t('Earlier week')}
              <select name="from" defaultValue={view.from ?? weeks[1]} className={inputClass}>
                {weeks.map((week) => (
                  <option key={week} value={week}>
                    {t('Week of {0}', week)}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-sm font-medium text-neutral-900">
              {t('Later week')}
              <select name="to" defaultValue={view.to ?? weeks[0]} className={inputClass}>
                {weeks.map((week) => (
                  <option key={week} value={week}>
                    {t('Week of {0}', week)}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" className={buttonClass}>
              {t('Compare')}
            </button>
          </form>
        )}

        {view.rows && view.from && view.to ? (
          <div className="overflow-x-auto rounded-lg border border-neutral-200">
            <table className="w-full min-w-[28rem] text-left text-sm">
              <caption className="sr-only">{t('Two check-ins side by side')}</caption>
              <thead className="bg-neutral-50">
                <tr>
                  <th scope="col" className="px-3 py-2 font-medium">
                    {t('Measure')}
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    {t('Week of {0}', view.from)}
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    {t('Week of {0}', view.to)}
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    {t('Difference')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {view.rows.map((row) => (
                  <tr key={row.label} className="border-t border-neutral-200 align-top">
                    <th scope="row" className="px-3 py-2 font-medium text-neutral-900">
                      {t(row.label)}
                    </th>
                    <td className="px-3 py-2">{t(row.earlier)}</td>
                    <td className="px-3 py-2">{t(row.later)}</td>
                    <td className="px-3 py-2">{t(row.difference)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-neutral-700">{t.maybe(view.message)}</p>
        )}
      </div>
    </section>
  );
}
