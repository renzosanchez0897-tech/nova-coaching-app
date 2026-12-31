import Link from 'next/link';
import { cardSurface } from '@/components/ui/classes';
import type { ComplianceBar, RosterInsights } from '@/lib/clients/insights';
import { clientTabHref } from '@/lib/clients/tabs';
import { useT } from '#language';

function signedKg(value: number): string {
  if (value === 0) return '0.0 kg';
  return `${value > 0 ? '+' : '−'}${Math.abs(value).toFixed(1)} kg`;
}

// The insights above the Clients list: the summary line, five tiles, and a chart of check-in compliance per client. These cover
// the whole roster, so the filters below do not change them.
export function ClientInsights({ insights, summary, bars }: { insights: RosterInsights; summary: string; bars: ComplianceBar[] }) {
  const t = useT();
  const tiles = [
    { label: t('Active clients'), value: String(insights.active), note: t('Of {0} on the roster', insights.clients) },
    { label: t('Needs you this week'), value: String(insights.needsYou), note: t('Check-in overdue or due today') },
    {
      label: t('Average compliance'),
      value: insights.averageCompliance === null ? 'No schedule' : `${insights.averageCompliance}%`,
      note:
        insights.complianceClients === 0
          ? t('Set a check-in schedule to see this')
          : t('{0} with a schedule, last 12 weeks', insights.complianceClients),
    },
    {
      label: t('Average weight change'),
      value: insights.averageWeightChangeKg === null ? 'No data' : signedKg(insights.averageWeightChangeKg),
      note:
        insights.weightClients === 0
          ? t('Needs two weigh-ins on check-ins')
          : t('{0} {1}, first to latest weigh-in', insights.weightClients, insights.weightClients === 1 ? t('client') : t('clients')),
    },
    { label: t('Check-ins overdue'), value: String(insights.overdue), note: t('Past their due day') },
  ];

  return (
    <section aria-labelledby="insights-title" className="space-y-4">
      <h2 id="insights-title" className="sr-only">
        {t('Insights')}
      </h2>
      <p className="text-base text-ink">{t(summary)}</p>

      {/* The first two tiles are the numbers a coach acts on, so they are the strong ones and take half a row each. On a
          wide screen all five share one row. A tile with no number yet ("No data") says so in a smaller, lighter size. */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-6 xl:grid-cols-[1.25fr_1.25fr_1fr_1fr_1fr]">
        {tiles.map((tile, index) => {
          const strong = index < 2;
          const span = strong ? 'sm:col-span-3' : index === tiles.length - 1 ? 'col-span-2' : 'sm:col-span-2';
          const size = !/\d/.test(tile.value)
            ? 'text-lg font-medium leading-9'
            : `${strong ? 'text-[40px]' : 'text-3xl'} font-semibold leading-tight`;
          return (
            <div key={tile.label} className={`coach-tile ${strong ? 'coach-tile-strong' : ''} ${span} space-y-1 p-4 xl:col-span-1`}>
              <p className={`coach-tile-small font-mono text-[11px] uppercase ${strong ? 'tracking-[0.12em]' : 'tracking-[0.02em]'}`}>
                {t(tile.label)}
              </p>
              <p className={size}>{t(tile.value)}</p>
              <p className="coach-tile-small text-xs">{t(tile.note)}</p>
            </div>
          );
        })}
      </div>

      <div className={`${cardSurface} space-y-4 p-5`}>
        <div className="space-y-1">
          <h3 className="text-base font-semibold text-ink">{t('Check-in compliance by client')}</h3>
          <p className="text-sm text-muted">
            {t('Check-in weeks sent against the schedule, over the last 12 weeks. Clients without a schedule are left out. Red marks a check-in that is overdue.')}
          </p>
        </div>
        {bars.length === 0 ? (
          <p className="text-sm text-muted">{t('No client has a check-in schedule yet.')}</p>
        ) : (
          <ol className="space-y-2">
            {bars.map((bar) => (
              <li key={bar.id} className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_auto] items-center gap-3 text-sm">
                <Link href={clientTabHref(bar.id, '')} className="truncate font-medium text-ink hover:underline">
                  {bar.name}
                </Link>
                <span aria-hidden="true" className="block h-2.5 overflow-hidden rounded-full bg-canvas">
                  <span
                    className={`block h-full rounded-full ${bar.state === 'overdue' ? 'bg-bad' : 'bg-accent'}`}
                    style={{ width: `${bar.percent}%` }}
                  />
                </span>
                <span className="whitespace-nowrap tabular-nums text-muted">
                  {t('{0}% · {1} of {2}', bar.percent, bar.submitted, bar.expected)}
                </span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}
