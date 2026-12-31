import { notFound } from 'next/navigation';
import { setCoachingSessionStatus } from '@/app/_actions/coaching-sessions';
import { LocalTime } from '@/components/local-time';
import { SubmitButton } from '@/components/submit-button';
import { cardClass, sectionTitleClass } from '@/components/styles';
import { EmptyState } from '@/components/ui/empty-state';
import { Badge } from '@/components/ui/badge';
import { localIsoDate } from '@/lib/dates';
import { isUuid } from '@/lib/input';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { SessionForm } from './session-form';
import { getT } from '@/lib/language/server';
import { useT } from '#language';

type SessionRow = {
  id: string;
  title: string;
  starts_at: string;
  duration_minutes: number;
  status: 'scheduled' | 'done' | 'cancelled';
};

const STATUS_LABEL: Record<SessionRow['status'], string> = { scheduled: 'Booked', done: 'Done', cancelled: 'Cancelled' };
const STATUS_TONE: Record<SessionRow['status'], 'accent' | 'good' | 'neutral'> = { scheduled: 'accent', done: 'good', cancelled: 'neutral' };

// The coach's sessions with one client: book one, then mark it done or cancelled. The client sees the same list.
export default async function ClientSessionsPage({ params }: { params: Promise<{ id: string }> }) {
  const t = await getT();
  await requireCoach();
  const { id } = await params;
  if (!isUuid(id)) notFound();

  const supabase = await createClient();
  const { data: client, error: clientError } = await supabase.from('clients').select('id, name').eq('id', id).maybeSingle();
  if (clientError) throw clientError;
  if (!client) notFound();

  const { data, error } = await supabase
    .from('coaching_sessions')
    .select('id, title, starts_at, duration_minutes, status')
    .eq('client_id', id)
    .order('starts_at', { ascending: false })
    .limit(200);
  if (error) throw error;
  const rows = (data ?? []) as SessionRow[];

  // Upcoming is booked and on or after today. Today comes from the same helper the calendar uses.
  const today = localIsoDate();
  const upcoming = rows
    .filter((row) => row.status === 'scheduled' && row.starts_at.slice(0, 10) >= today)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const past = rows.filter((row) => !upcoming.includes(row));

  return (
    <div className="space-y-8">
      <section className="space-y-3" aria-labelledby="book-title">
        <h2 id="book-title" className={sectionTitleClass}>
          {t('Book a session')}
        </h2>
        <div className={cardClass}>
          <SessionForm clientId={id} />
        </div>
      </section>

      <section className="space-y-3" aria-labelledby="upcoming-title">
        <h2 id="upcoming-title" className={sectionTitleClass}>
          {t('Upcoming')}
        </h2>
        {upcoming.length === 0 ? (
          <EmptyState title={t('No sessions booked')} body={t('Book a session above. It shows on your Calendar and on this client’s list.')} />
        ) : (
          <ul className="space-y-3">
            {upcoming.map((row) => (
              <SessionItem key={row.id} row={row} clientId={id} />
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3" aria-labelledby="past-title">
        <h2 id="past-title" className={sectionTitleClass}>
          {t('Earlier')}
        </h2>
        {past.length === 0 ? (
          <p className="text-sm text-neutral-700">{t('No earlier sessions.')}</p>
        ) : (
          <ul className="space-y-3">
            {past.map((row) => (
              <SessionItem key={row.id} row={row} clientId={id} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function SessionItem({ row, clientId }: { row: SessionRow; clientId: string }) {
  const t = useT();
  const open = row.status === 'scheduled';
  return (
    <li className={`${cardClass} flex flex-wrap items-center justify-between gap-3`}>
      <div className="space-y-1">
        <p className="font-medium text-neutral-900">{t(row.title)}</p>
        <p className="text-sm text-neutral-700">
          <LocalTime iso={row.starts_at} /> {t('· {0} min', row.duration_minutes)}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={STATUS_TONE[row.status]}>{t(STATUS_LABEL[row.status])}</Badge>
        {open ? (
          <>
            <form action={setCoachingSessionStatus}>
              <input type="hidden" name="id" value={row.id} />
              <input type="hidden" name="clientId" value={clientId} />
              <input type="hidden" name="status" value="done" />
              <SubmitButton label={t('Mark done')} pendingLabel={t('Saving...')} variant="secondary" />
            </form>
            <form action={setCoachingSessionStatus}>
              <input type="hidden" name="id" value={row.id} />
              <input type="hidden" name="clientId" value={clientId} />
              <input type="hidden" name="status" value="cancelled" />
              <SubmitButton label={t('Cancel')} pendingLabel={t('Saving...')} variant="secondary" />
            </form>
          </>
        ) : null}
      </div>
    </li>
  );
}
