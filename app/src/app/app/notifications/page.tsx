import Link from 'next/link';
import { cardClass, linkClass } from '@/components/styles';
import { EmptyState } from '@/components/ui/empty-state';
import { LocalTime } from '@/components/local-time';
import { requireClient } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { dismissNotifications } from '../_actions/notifications';
import { MarkRead } from './mark-read';
import { getT } from '@/lib/language/server';

type Row = { id: string; title: string; body: string | null; link: string | null; created_at: string };

// The client's notifications, newest first. Opening the page marks them read; dismissing removes one from the list.
export default async function NotificationsPage() {
  const t = await getT();
  await requireClient();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('notifications')
    .select('id, title, body, link, created_at')
    .is('dismissed_at', null)
    .order('created_at', { ascending: false });
  if (error) throw error;
  const rows = (data ?? []) as Row[];

  return (
    <section className="space-y-4" aria-labelledby="notifications-title">
      <MarkRead />
      <div className="flex items-center justify-between gap-3">
        <h1 id="notifications-title" className="font-serif text-3xl font-medium">
          {t('Notifications')}
        </h1>
        {rows.length > 0 ? (
          <form action={dismissNotifications}>
            <button type="submit" className={`${linkClass} min-h-11`}>
              {t('Clear all')}
            </button>
          </form>
        ) : null}
      </div>
      {rows.length === 0 ? (
        <EmptyState title={t('Nothing new')} body={t('Plans from your coach and other updates show here.')} />
      ) : (
        <ul className="space-y-3">
          {rows.map((row) => (
            <li key={row.id} className={`${cardClass} space-y-2`}>
              <p className="font-semibold text-neutral-900">{t(row.title)}</p>
              {row.body ? <p className="text-sm text-neutral-800">{row.body}</p> : null}
              <p className="text-xs text-neutral-600">
                <LocalTime iso={row.created_at} />
              </p>
              <div className="flex items-center gap-4">
                {row.link ? (
                  <Link href={row.link} className={`${linkClass} inline-flex min-h-11 items-center`}>
                    {t('Open|button')}
                  </Link>
                ) : null}
                <form action={dismissNotifications}>
                  <input type="hidden" name="id" value={row.id} />
                  <button type="submit" className={`${linkClass} min-h-11`}>
                    {t('Dismiss')}
                  </button>
                </form>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
