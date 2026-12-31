import Link from 'next/link';
import { CheckInBadge } from '@/components/clients/check-in-badge';
import { cardClass, linkClass } from '@/components/styles';
import { Badge } from '@/components/ui/badge';
import { buttonBase, buttonVariants } from '@/components/ui/classes';
import { listChatHref, type ListFilters } from '@/lib/clients/filters';
import { compliancePercent } from '@/lib/clients/insights';
import { clientTabHref } from '@/lib/clients/tabs';
import type { RosterRow } from '@/lib/clients/workspace';
import { clientPhaseLabel, clientStatusLabel } from '@/lib/import/labels';
import { useT } from '#language';

// The quick links on each card: the four pages a coach opens most from the list.
const QUICK_LINKS = [
  { slug: '', label: 'Overview' },
  { slug: 'check-ins', label: 'Check-ins' },
  { slug: 'nutrition', label: 'Nutrition' },
];

function goalsLine(row: RosterRow): string {
  return `${row.goals.open} open · ${row.goals.done} done`;
}

function complianceLine(row: RosterRow): string {
  const percent = compliancePercent(row.compliance);
  if (row.compliance === null || percent === null) return 'No schedule';
  return `${percent}% · ${row.compliance.submitted} of ${row.compliance.expected}`;
}

export function ClientCards({ rows, filters }: { rows: RosterRow[]; filters: ListFilters }) {
  const t = useT();
  return (
    <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {rows.map((row) => (
        <li key={row.id} className={`${cardClass} flex flex-col gap-3`}>
          <div className="flex items-start justify-between gap-3">
            <Link href={clientTabHref(row.id, '')} className={`${linkClass} text-base font-semibold`}>
              {row.name}
            </Link>
            <CheckInBadge state={row.checkIn.state} />
          </div>
          <p className="text-sm text-neutral-700">
            {t(clientStatusLabel(row.status))}
            {clientPhaseLabel(row.phase) ? ` · ${t.maybe(clientPhaseLabel(row.phase))}` : null}
            {row.program_phase_name ? ` · ${t(row.program_phase_name)}` : null}
          </p>
          <dl className="grid grid-cols-2 gap-2 text-sm">
            <div>
              <dt className="text-neutral-600">{t('Last check-in')}</dt>
              <dd className="text-neutral-900">{row.lastCheckIn ?? t('None yet')}</dd>
            </div>
            <div>
              <dt className="text-neutral-600">{t('Goals')}</dt>
              <dd className="text-neutral-900">{t(goalsLine(row))}</dd>
            </div>
            <div>
              <dt className="text-neutral-600">{t('Compliance')}</dt>
              <dd className="text-neutral-900">{t(complianceLine(row))}</dd>
            </div>
          </dl>
          {row.tags.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {row.tags.map((tag) => (
                <Badge key={tag} tone="neutral">
                  {tag}
                </Badge>
              ))}
            </div>
          ) : null}
          <div className="mt-auto flex items-center gap-2">
            <Link href={clientTabHref(row.id, '')} className={`${buttonBase} ${buttonVariants.soft} flex-1`}>
              {t('View client')} <span aria-hidden="true">→</span>
            </Link>
            <Link
              href={listChatHref(filters, row.id)}
              scroll={false}
              aria-label={t('Message {0}', row.name)}
              title={t('Message')}
              className={`${buttonBase} ${buttonVariants.secondary} px-3`}
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z" />
              </svg>
            </Link>
          </div>
          <nav aria-label={t('{0} quick links', row.name)} className="flex flex-wrap gap-2 text-sm">
            {QUICK_LINKS.map((link) => (
              <Link key={link.slug || 'overview'} href={clientTabHref(row.id, link.slug)} className={linkClass}>
                {t(link.label)}
              </Link>
            ))}
          </nav>
        </li>
      ))}
    </ul>
  );
}

export function ClientTable({ rows }: { rows: RosterRow[] }) {
  const t = useT();
  return (
    <div className="overflow-x-auto rounded-lg border border-neutral-200 bg-white">
      <table className="w-full min-w-[46rem] text-left text-sm">
        <caption className="sr-only">{t('Clients, by name')}</caption>
        <thead className="bg-neutral-50">
          <tr>
            <th scope="col" className="px-3 py-2 font-medium">{t('Client')}</th>
            <th scope="col" className="px-3 py-2 font-medium">{t('Status')}</th>
            <th scope="col" className="px-3 py-2 font-medium">{t('Program phase')}</th>
            <th scope="col" className="px-3 py-2 font-medium">{t('Imported phase')}</th>
            <th scope="col" className="px-3 py-2 font-medium">{t('Check-in')}</th>
            <th scope="col" className="px-3 py-2 font-medium">{t('Last check-in')}</th>
            <th scope="col" className="px-3 py-2 font-medium">{t('Goals')}</th>
            <th scope="col" className="px-3 py-2 font-medium">{t('Tags')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className="border-t border-neutral-200 align-top">
              <th scope="row" className="px-3 py-2 font-medium">
                <Link href={clientTabHref(row.id, '')} className={linkClass}>
                  {row.name}
                </Link>
              </th>
              <td className="px-3 py-2">{t(clientStatusLabel(row.status))}</td>
              <td className="px-3 py-2">{t.maybe(row.program_phase_name) ?? '-'}</td>
              <td className="px-3 py-2">{t.maybe(clientPhaseLabel(row.phase)) ?? '-'}</td>
              <td className="px-3 py-2">
                <CheckInBadge state={row.checkIn.state} />
              </td>
              <td className="px-3 py-2">{row.lastCheckIn ?? t('None yet')}</td>
              <td className="px-3 py-2">{t(goalsLine(row))}</td>
              <td className="px-3 py-2">{row.tags.length > 0 ? row.tags.join(', ') : '-'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
