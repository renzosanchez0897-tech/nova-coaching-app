import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChatPane } from '@/components/chat/chat-pane';
import { linkClass } from '@/components/styles';
import { loadCoachThread } from '@/lib/coach-thread';
import { isUuid } from '@/lib/input';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { getT } from '@/lib/language/server';

// One thread per client, drawn as a chat. The coach sees the client's messages under the client's name. The side chat on the
// overview opens the same thread, so both read through loadCoachThread.
export default async function CoachClientMessagesPage({ params }: { params: Promise<{ id: string }> }) {
  const t = await getT();
  const viewer = await requireCoach();
  const { id } = await params;
  if (!isUuid(id)) notFound();

  const supabase = await createClient();
  const thread = await loadCoachThread(supabase, id, viewer.userId);
  if (!thread) notFound();

  return (
    <section className="space-y-3" aria-labelledby="thread-title">
      <p className="text-sm">
        <Link href={`/coach/clients/${thread.clientId}`} className={linkClass}>
          {t('Back to {0}', thread.clientName)}
        </Link>
      </p>
      <h2 id="thread-title" className="sr-only">
        {t('Messages with {0}', thread.clientName)}
      </h2>
      <div className="flex h-[70dvh] min-h-[28rem] flex-col overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface">
        <ChatPane
          clientId={thread.clientId}
          clientName={thread.clientName}
          joined={thread.joined}
          items={thread.items}
          profileHref={`/coach/clients/${thread.clientId}`}
        />
      </div>
      <p className="text-sm">
        <Link href={`/coach/messages?client=${thread.clientId}`} className={linkClass}>
          {t('Open in the messages inbox')}
        </Link>
      </p>
    </section>
  );
}
