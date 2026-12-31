import Link from 'next/link';
import { markFormCheckInReviewed } from '@/app/_actions/check-in-review';
import { CheckInBadge } from '@/components/clients/check-in-badge';
import { FormMediaLinks } from '@/components/form-media-links';
import { MediaCompare } from '@/components/media-compare';
import { CheckInMenu } from './check-in-menu';
import { LocalTime } from '@/components/local-time';
import { SubmitButton } from '@/components/submit-button';
import { cardClass, linkClass, sectionTitleClass } from '@/components/styles';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader } from '@/components/ui/page-header';
import { loadSubmissionLines, type SubmissionLines } from '@/lib/coach-form-reads';
import { loadRoster } from '@/lib/clients/workspace';
import { localIsoDate } from '@/lib/dates';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { getT } from '@/lib/language/server';
import { useT } from '#language';
import { answerLine } from '@/lib/language/translate';

const LIST_LIMIT = 200;
const REVIEWED_SHOWN = 20;

const FILTERS = [
  { show: 'all', label: 'All' },
  { show: 'waiting', label: 'Waiting for review' },
  { show: 'reviewed', label: 'Reviewed' },
] as const;

// The coach's review queue across the roster: the weekly check-ins made on the form, waiting for a review, clients whose
// check-in is due or overdue, and the latest reviewed ones. Marking one reviewed is recorded with the coach and the time.
// A filter at the top shows only the waiting or only the reviewed check-ins.
export default async function CheckInsInboxPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const t = await getT();
  await requireCoach();
  const { show: showParam } = await searchParams;
  const show = showParam === 'waiting' || showParam === 'reviewed' ? showParam : 'all';
  const today = localIsoDate();
  const supabase = await createClient();

  const [roster, checkIns] = await Promise.all([
    loadRoster(supabase, today),
    loadSubmissionLines(supabase, 'check_in', { limit: LIST_LIMIT }),
  ]);

  const names = new Map(roster.map((row) => [row.id, row.name]));
  // The check-ins are newest first, so the next one of the same client further down is the week before.
  const previousOf = new Map<string, SubmissionLines>();
  checkIns.forEach((row, index) => {
    const before = checkIns.slice(index + 1).find((other) => other.clientId === row.clientId);
    if (before) previousOf.set(row.id, before);
  });
  const pending = checkIns.filter((row) => row.reviewedAt === null);
  const reviewed = checkIns.filter((row) => row.reviewedAt !== null).slice(0, REVIEWED_SHOWN);
  const attention = roster
    .filter((row) => row.checkIn.state === 'overdue' || row.checkIn.state === 'due')
    .sort((a, b) => (a.checkIn.state === b.checkIn.state ? a.name.localeCompare(b.name) : a.checkIn.state === 'overdue' ? -1 : 1));

  return (
    <div className="space-y-8">
      <PageHeader title={t('Check-ins')} description={t('Check-ins waiting for your review, clients who are due or overdue, and what you have reviewed.')} />

      <nav aria-label={t('Filter check-ins')} className="flex flex-wrap gap-2">
        {FILTERS.map((filter) => {
          const active = filter.show === show;
          return (
            <Link
              key={filter.show}
              href={filter.show === 'all' ? '/coach/check-ins' : `/coach/check-ins?show=${filter.show}`}
              aria-current={active ? 'page' : undefined}
              className={`inline-flex min-h-11 items-center rounded-full border px-4 text-sm ${
                active ? 'border-primary bg-primary-soft font-medium text-primary' : 'border-neutral-300 text-neutral-800'
              }`}
            >
              {t(filter.label)}
            </Link>
          );
        })}
      </nav>

      {show === 'reviewed' ? null : (
        <section className="space-y-3" aria-labelledby="pending-title">
          <h2 id="pending-title" className={sectionTitleClass}>
            {t('Waiting for review ({0})', pending.length)}
          </h2>
          {pending.length === 0 ? (
            <EmptyState title={t('Nothing to review')} body={t('Check-ins that clients send show here until you mark them reviewed.')} />
          ) : (
            <ul className="space-y-3">
              {pending.map((row) => (
                <li key={row.id} className={`${cardClass} flex flex-wrap items-start justify-between gap-3`}>
                  <CheckInSummary row={row} name={names.get(row.clientId) ?? 'Client'} previous={previousOf.get(row.id)} />
                  <div className="flex flex-wrap items-center gap-2">
                    <form action={markFormCheckInReviewed}>
                      <input type="hidden" name="id" value={row.id} />
                      <SubmitButton label={t('Mark reviewed')} pendingLabel={t('Saving...')} variant="secondary" />
                    </form>
                    <CheckInMenu id={row.id} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {show === 'reviewed' ? null : (
        <section className="space-y-3" aria-labelledby="attention-title">
          <h2 id="attention-title" className={sectionTitleClass}>
            {t('Due or overdue ({0})', attention.length)}
          </h2>
          {attention.length === 0 ? (
            <EmptyState title={t('Nobody is due')} body={t('Clients with a check-in day set show here when their check-in is due or late.')} />
          ) : (
            <ul className="space-y-3">
              {attention.map((row) => (
                <li key={row.id} className={`${cardClass} flex flex-wrap items-center justify-between gap-3`}>
                  <div className="space-y-1">
                    <p className="font-medium text-neutral-900">
                      <Link href={`/coach/clients/${row.id}/check-ins`} className={linkClass}>
                        {row.name}
                      </Link>
                    </p>
                    <p className="text-sm text-neutral-700">
                      {row.checkIn.dueOn ? t('Due on {0}', row.checkIn.dueOn) : t('No check-in yet')}
                      {row.lastCheckIn ? t(', last one for the week of {0}', row.lastCheckIn) : ''}
                    </p>
                  </div>
                  <CheckInBadge state={row.checkIn.state} />
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {show === 'waiting' ? null : (
        <section className="space-y-3" aria-labelledby="reviewed-title">
          <h2 id="reviewed-title" className={sectionTitleClass}>
            {t('Reviewed')}
          </h2>
          {reviewed.length === 0 ? (
            <EmptyState title={t('No reviews yet')} body={t('Check-ins you mark reviewed are listed here, newest first.')} />
          ) : (
            <ul className="space-y-3">
              {reviewed.map((row) => (
                <li key={row.id} className={cardClass}>
                  <CheckInSummary row={row} name={names.get(row.clientId) ?? 'Client'} previous={previousOf.get(row.id)} />
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm text-neutral-700">
                      {t('Reviewed')} <LocalTime iso={row.reviewedAt as string} />
                    </p>
                    <CheckInMenu id={row.id} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}

function CheckInSummary({ row, name, previous }: { row: SubmissionLines; name: string; previous?: SubmissionLines }) {
  const t = useT();
  return (
    <div className="space-y-2">
      <p className="font-medium text-neutral-900">
        <Link href={`/coach/clients/${row.clientId}/check-ins`} className={linkClass}>
          {name}
        </Link>
      </p>
      <p className="text-sm text-neutral-700">{t('Week of {0}', row.forDate)}</p>
      <FormMediaLinks media={row.media} />
      {previous ? (
        <MediaCompare
          current={row.media}
          previous={previous.media}
          currentLabel={`Week of ${row.forDate}`}
          previousLabel={`Week of ${previous.forDate}`}
        />
      ) : null}
      {row.lines.map((line) => (
        <p key={line} className="text-sm text-neutral-800">
          {answerLine(t, line)}
        </p>
      ))}
      <p className="text-xs text-neutral-600">
        {t('Submitted')} <LocalTime iso={row.submittedAt} />
      </p>
    </div>
  );
}
