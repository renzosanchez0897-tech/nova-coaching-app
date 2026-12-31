import Link from 'next/link';
import type { ThreadMessage } from '@/components/message-item';
import { SendMessageForm } from '@/components/send-message-form';
import { initialsOf } from '@/lib/messages';
import { ChatLog } from './chat-log';
import { ThreadList } from './thread-list';
import { useT } from '#language';

// One open conversation: the header with the client's name, the messages, and the composer at the bottom.
export function ChatPane({
  clientId,
  clientName,
  joined,
  items,
  profileHref,
  backHref,
}: {
  clientId: string;
  clientName: string;
  joined: boolean;
  items: ThreadMessage[];
  profileHref: string;
  backHref?: string;
}) {
  const t = useT();
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex items-center gap-3 border-b border-line bg-surface px-4 py-3">
        {backHref ? (
          <Link href={backHref} className="text-sm text-accent underline md:hidden">
            {t('Back|button')}
          </Link>
        ) : null}
        <span
          aria-hidden="true"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent-soft text-xs font-semibold text-accent"
        >
          {initialsOf(clientName)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold text-ink">{clientName}</p>
          {joined ? null : <p className="text-xs text-muted">{t('Not joined yet. They will see messages once they join.')}</p>}
        </div>
        <Link href={profileHref} className="shrink-0 text-sm text-accent underline">
          {t('Profile')}
        </Link>
      </header>

      <ChatLog count={items.length}>
        {items.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted">{t('No messages yet. Say hello below.')}</p>
        ) : (
          <ThreadList items={items} />
        )}
      </ChatLog>

      <SendMessageForm clientId={clientId} />
    </div>
  );
}
