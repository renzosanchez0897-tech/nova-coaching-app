import Link from 'next/link';
import { ClientCards, ClientTable } from '@/components/clients/client-list';
import { ClientInsights } from '@/components/clients/client-insights';
import { buttonClass, cardClass, inputClass, linkClass, secondaryButtonClass, sectionTitleClass } from '@/components/styles';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader } from '@/components/ui/page-header';
import {
  applyListFilters,
  CHECKIN_FILTERS,
  checkInCounts,
  distinctPhases,
  distinctProgramPhases,
  distinctTags,
  listHref,
  parseListFilters,
  STATUS_FILTERS,
} from '@/lib/clients/filters';
import { complianceBars, rosterInsights, summaryLine, weightChangeKg, type InsightClient } from '@/lib/clients/insights';
import { loadRoster, loadWeighIns } from '@/lib/clients/workspace';
import { localIsoDate } from '@/lib/dates';
import { clientPhaseLabel } from '@/lib/import/labels';
import { isUuid } from '@/lib/input';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { canSendMail } from '@/lib/mail';
import { AddClientForm } from './clients/add-client-form';
import { getT } from '@/lib/language/server';

const STATUS_LABEL: Record<(typeof STATUS_FILTERS)[number], string> = { all: 'Any', invited: 'Invited', active: 'Active' };

const CHECKIN_LABEL: Record<(typeof CHECKIN_FILTERS)[number], string> = {
  all: 'All',
  overdue: 'Overdue',
  due: 'Due today',
  on_time: 'On time',
  no_check_in: 'No check-in yet',
  not_scheduled: 'No schedule',
};

// The dashboard is the client roster: search, filters, the check-in chips, and cards or a table. Adding a client is at the foot
// of the page. The side chat for a client opens from the coach layout, when the address names one.
export default async function DashboardPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await getT();
  await requireCoach();
  const params = await searchParams;
  const filters = parseListFilters(params);
  const chatParam = Array.isArray(params.chat) ? params.chat[0] : params.chat;
  const supabase = await createClient();
  const [roster, weighIns] = await Promise.all([loadRoster(supabase, localIsoDate()), loadWeighIns(supabase)]);
  const chatClient = chatParam && isUuid(chatParam) ? (roster.find((row) => row.id === chatParam) ?? null) : null;
  const insightClients: InsightClient[] = roster.map((row) => ({
    id: row.id,
    name: row.name,
    status: row.status,
    checkInState: row.checkIn.state,
    compliance: row.compliance,
    weightChangeKg: weightChangeKg(weighIns.get(row.id) ?? []),
  }));
  const insights = rosterInsights(insightClients);
  const { data: phaseRows, error: phaseError } = await supabase.from('phases').select('id, name').order('position');
  if (phaseError) throw phaseError;
  const startingPhases = (phaseRows ?? []) as { id: string; name: string }[];
  const rows = applyListFilters(roster, filters);
  const counts = checkInCounts(roster);
  const phases = distinctPhases(roster);
  const programPhases = distinctProgramPhases(roster);
  const tags = distinctTags(roster);

  return (
    <div className="space-y-8">
      <PageHeader
        title={t('Dashboard')}
        description={t("{0} {1} on your roster. Check-in states are worked out from each client's schedule.", roster.length, roster.length === 1 ? t('client') : t('clients'))}
      />

      <ClientInsights insights={insights} summary={summaryLine(insights)} bars={complianceBars(insightClients)} />

      <form method="get" action="/coach" className={`${cardClass} grid gap-4 sm:grid-cols-2 lg:grid-cols-5`} aria-label={t('Filter clients')}>
        <label className="space-y-1 text-sm font-medium text-neutral-900">
          {t('Search by name')}
          <input name="q" defaultValue={filters.q} className={inputClass} />
        </label>
        <label className="space-y-1 text-sm font-medium text-neutral-900">
          {t('Status')}
          <select name="status" defaultValue={filters.status} className={inputClass}>
            {STATUS_FILTERS.map((value) => (
              <option key={value} value={value}>
                {t(STATUS_LABEL[value])}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-sm font-medium text-neutral-900">
          {t('Imported phase')}
          <select name="phase" defaultValue={filters.phase} className={inputClass}>
            <option value="">{t('Any')}</option>
            {phases.map((value) => (
              <option key={value} value={value}>
                {t.maybe(clientPhaseLabel(value)) ?? value}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-sm font-medium text-neutral-900">
          {t('Program phase')}
          <select name="program" defaultValue={filters.program} className={inputClass}>
            <option value="">{t('Any')}</option>
            {programPhases.map((phase) => (
              <option key={phase.id} value={phase.id}>
                {t(phase.name)}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-sm font-medium text-neutral-900">
          {t('Tag')}
          <select name="tag" defaultValue={filters.tag} className={inputClass}>
            <option value="">{t('Any')}</option>
            {tags.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-sm font-medium text-neutral-900">
          {t('Check-in')}
          <select name="checkIn" defaultValue={filters.checkIn} className={inputClass}>
            {CHECKIN_FILTERS.map((value) => (
              <option key={value} value={value}>
                {t(CHECKIN_LABEL[value])}
              </option>
            ))}
          </select>
        </label>
        <input type="hidden" name="view" value={filters.view} />
        {chatClient ? <input type="hidden" name="chat" value={chatClient.id} /> : null}
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2 lg:col-span-5">
          <button type="submit" className={buttonClass}>
            {t('Apply filters')}
          </button>
          <Link href="/coach" className={linkClass}>
            {t('Clear filters')}
          </Link>
        </div>
      </form>

      <nav aria-label={t('Check-in state')} className="flex flex-wrap gap-2">
        {CHECKIN_FILTERS.map((value) => {
          const current = filters.checkIn === value;
          return (
            <Link
              key={value}
              href={listHref({ ...filters, checkIn: value })}
              aria-current={current ? 'true' : undefined}
              className={`inline-flex min-h-9 items-center rounded-[var(--radius-chip)] border px-3 text-sm ${
                current ? 'border-accent bg-accent-soft text-accent' : 'border-line bg-surface text-ink hover:bg-canvas'
              }`}
            >
              {t(CHECKIN_LABEL[value])} ({counts[value]})
            </Link>
          );
        })}
      </nav>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-neutral-700" role="status">
          {t('Showing {0} of {1}', rows.length, roster.length)}
        </p>
        <nav aria-label={t('View')} className="flex gap-2">
          {(['cards', 'table'] as const).map((view) => (
            <Link
              key={view}
              href={listHref({ ...filters, view })}
              aria-current={filters.view === view ? 'true' : undefined}
              className={`${secondaryButtonClass} ${filters.view === view ? 'border-accent text-accent' : ''}`}
            >
              {view === 'cards' ? t('Cards') : t('Table')}
            </Link>
          ))}
        </nav>
      </div>

      <section className="space-y-3" aria-labelledby="roster-title">
        <h2 id="roster-title" className={sectionTitleClass}>
          {t('Roster')}
        </h2>
        {roster.length === 0 ? (
          <EmptyState title={t('No clients yet')} body={t('Add your first client below, or import a client file from the Import page.')} />
        ) : rows.length === 0 ? (
          <EmptyState title={t('No clients match these filters')} body={t('Change or clear the filters to see more clients.')} />
        ) : filters.view === 'table' ? (
          <ClientTable rows={rows} />
        ) : (
          <ClientCards rows={rows} filters={filters} />
        )}
      </section>

      <section className="space-y-3" aria-labelledby="add-title">
        <h2 id="add-title" className={sectionTitleClass}>
          {t('Add a client')}
        </h2>
        <div className={cardClass}>
          <AddClientForm phases={startingPhases} canEmail={canSendMail()} />
        </div>
      </section>
    </div>
  );
}
