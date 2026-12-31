'use client';

import Link from 'next/link';
import { useId, useState } from 'react';
import type { ThreadMessage } from '@/components/message-item';
import { SendMessageForm } from '@/components/send-message-form';
import { focusRing } from '@/components/ui/classes';
import { filterThread } from '@/lib/messages';
import { ChatLog } from './chat-log';
import { ThreadList } from './thread-list';
import { useT } from '#language';

const iconButton = `inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-control)] text-muted hover:bg-canvas hover:text-ink ${focusRing}`;

// The chat panel docked on the right of the screen. The header has the client's name, a search for this conversation and a
// close link. Closing goes to closeHref, so the page is back in its normal state with no client-side memory of the panel.
export function ChatDock({
  clientId,
  clientName,
  joined,
  items,
  closeHref,
  onChanged,
}: {
  clientId: string;
  clientName: string;
  joined: boolean;
  items: ThreadMessage[];
  closeHref: string;
  // Called after a message is sent, edited or deleted, so the host reloads the thread.
  onChanged?: () => void;
}) {
  const t = useT();
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const searchId = useId();
  const matches = filterThread(items, query);
  const searchingNow = searching && query.trim() !== '';

  return (
    <aside
      aria-label={t('Chat with {0}', clientName)}
      className="fixed inset-y-0 right-0 z-40 flex w-full max-w-md flex-col border-l border-line bg-surface shadow-2xl"
    >
      <header className="flex items-center gap-2 border-b border-line px-4 py-3">
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-semibold text-ink">{clientName}</h2>
          {joined ? null : <p className="text-xs text-muted">{t('Not joined yet. They will see messages once they join.')}</p>}
        </div>
        <button
          type="button"
          aria-label={t('Search this conversation')}
          aria-expanded={searching}
          aria-controls={searchId}
          onClick={() => {
            setSearching((open) => !open);
            setQuery('');
          }}
          className={iconButton}
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="11" cy="11" r="6.5" />
            <path d="m20 20-4.2-4.2" />
          </svg>
        </button>
        <Link href={closeHref} scroll={false} aria-label={t('Close chat')} className={iconButton}>
          <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
            <path d="M6 6l12 12M18 6 6 18" />
          </svg>
        </Link>
      </header>

      {searching ? (
        <div id={searchId} className="space-y-1 border-b border-line p-3">
          <label htmlFor={`${searchId}-input`} className="sr-only">
            {t('Search this conversation')}
          </label>
          <input
            id={`${searchId}-input`}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('Search messages')}
            autoFocus
            className={`w-full rounded-[var(--radius-control)] border border-line bg-canvas px-3 py-2 text-sm text-ink ${focusRing}`}
          />
          {searchingNow ? (
            <p role="status" className="text-xs text-muted">
              {matches.length} {matches.length === 1 ? t('match') : t('matches')}
            </p>
          ) : null}
        </div>
      ) : null}

      <ChatLog count={matches.length}>
        {items.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted">{t('No messages yet. Say hello below.')}</p>
        ) : matches.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted">{t('No messages match “{0}”.', query.trim())}</p>
        ) : (
          <ThreadList items={items} query={query} onChanged={onChanged} />
        )}
      </ChatLog>

      <SendMessageForm clientId={clientId} showAttachmentStubs onSent={onChanged} />
    </aside>
  );
}
