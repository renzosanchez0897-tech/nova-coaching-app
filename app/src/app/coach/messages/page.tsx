import Link from 'next/link';
import { ChatPane } from '@/components/chat/chat-pane';
import { LocalTime } from '@/components/local-time';
import { EmptyState } from '@/components/ui/empty-state';
import { loadCoachThread } from '@/lib/coach-thread';
import { loadRoster, type RosterRow } from '@/lib/clients/workspace';
import { localIsoDate } from '@/lib/dates';
import { initialsOf } from '@/lib/messages';
import { isUuid } from '@/lib/input';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { getT } from '@/lib/language/server';
import type { Translate } from '@/lib/language/translate';

type SearchParams = Promise<{ client?: string }>;

type ConversationRow = { id: string; client_id: string };
type MemberRow = { conversation_id: string; last_read_at: string };
type MessageRow = {
  id: string;
  conversation_id: string;
  sender_id: string;
  body: string | null;
  created_at: string;
  edited_at: string | null;
  deleted_at: string | null;
  video_path: string | null;
};

const LIST_LIMIT = 1000;

type ListRow = {
  id: string;
  name: string;
  joined: boolean;
  lastAt: string | null;
  preview: string;
  unread: number;
};

// The coach's messages, as a chat: the people on the left, the open conversation on the right. Opening a person
// creates their thread if it does not exist yet, and marks it read. Group chats and broadcasts are not built.
export default async function MessagesPage({ searchParams }: { searchParams: SearchParams }) {
  const t = await getT();
  const viewer = await requireCoach();
  const { client } = await searchParams;
  const supabase = await createClient();
  const roster = await loadRoster(supabase, localIsoDate());
  const selectedId = client && isUuid(client) && roster.some((row) => row.id === client) ? client : null;

  const [conversationsResult, membersResult] = await Promise.all([
    supabase.from('conversations').select('id, client_id'),
    supabase.from('conversation_members').select('conversation_id, last_read_at').eq('user_id', viewer.userId),
  ]);
  if (conversationsResult.error) throw conversationsResult.error;
  if (membersResult.error) throw membersResult.error;

  const conversations = (conversationsResult.data ?? []) as ConversationRow[];
  const members = new Map(((membersResult.data ?? []) as MemberRow[]).map((row) => [row.conversation_id, row.last_read_at]));
  const conversationOf = new Map(conversations.map((row) => [row.client_id, row.id]));

  let messages: MessageRow[] = [];
  if (conversations.length > 0) {
    const { data, error } = await supabase
      .from('messages')
      .select('id, conversation_id, sender_id, body, created_at, edited_at, deleted_at, video_path')
      .in('conversation_id', conversations.map((row) => row.id))
      .order('created_at', { ascending: false })
      .limit(LIST_LIMIT);
    if (error) throw error;
    messages = (data ?? []) as MessageRow[];
  }
  const byConversation = new Map<string, MessageRow[]>();
  for (const message of messages) {
    byConversation.set(message.conversation_id, [...(byConversation.get(message.conversation_id) ?? []), message]);
  }

  const list: ListRow[] = roster.map((person: RosterRow) => listRow(person, conversationOf, byConversation, members, viewer.userId, t));
  list.sort((a, b) => {
    if (a.lastAt === null && b.lastAt === null) return a.name.localeCompare(b.name);
    if (a.lastAt === null) return 1;
    if (b.lastAt === null) return -1;
    return b.lastAt.localeCompare(a.lastAt);
  });

  const open = selectedId ? await loadCoachThread(supabase, selectedId, viewer.userId) : null;

  return (
    <div className="flex h-[calc(100dvh-10rem)] min-h-[32rem] overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface">
      <aside
        aria-label={t('Conversations')}
        className={`${selectedId ? 'hidden md:flex' : 'flex'} w-full min-w-0 flex-col border-r border-line md:w-80 md:shrink-0`}
      >
        <header className="border-b border-line px-4 py-3">
          <h1 className="text-lg font-semibold text-ink">{t('Messages')}</h1>
        </header>
        {list.length === 0 ? (
          <div className="p-4">
            <EmptyState title={t('No clients yet')} body={t('Add a client, and their conversation shows here.')} />
          </div>
        ) : (
          <ul className="flex-1 overflow-y-auto">
            {list.map((row) => {
              const selected = row.id === selectedId;
              return (
                <li key={row.id}>
                  <Link
                    href={`/coach/messages?client=${row.id}`}
                    aria-current={selected ? 'true' : undefined}
                    className={`flex items-center gap-3 border-b border-line px-4 py-3 hover:bg-canvas ${selected ? 'bg-canvas' : ''}`}
                  >
                    <span
                      aria-hidden="true"
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent-soft text-sm font-semibold text-accent"
                    >
                      {initialsOf(row.name)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="truncate font-medium text-ink">{row.name}</span>
                        {row.lastAt ? (
                          <span className="shrink-0 text-xs text-muted">
                            <LocalTime iso={row.lastAt} />
                          </span>
                        ) : null}
                      </span>
                      <span className="block truncate text-sm text-muted">{row.preview}</span>
                    </span>
                    {row.unread > 0 ? (
                      <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-accent px-1.5 text-xs font-semibold text-white">
                        {row.unread}
                      </span>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </aside>

      <section className={`${selectedId ? 'flex' : 'hidden md:flex'} min-w-0 flex-1 flex-col`}>
        {open ? (
          <ChatPane
            clientId={open.clientId}
            clientName={open.clientName}
            joined={open.joined}
            items={open.items}
            profileHref={`/coach/clients/${open.clientId}`}
            backHref="/coach/messages"
          />
        ) : (
          <div className="flex flex-1 items-center justify-center p-8">
            <EmptyState title={t('Choose a conversation')} body={t('Pick a client on the left to read the chat and reply.')} />
          </div>
        )}
      </section>
    </div>
  );
}

function listRow(
  person: RosterRow,
  conversationOf: Map<string, string>,
  byConversation: Map<string, MessageRow[]>,
  members: Map<string, string>,
  viewerId: string,
  t: Translate,
): ListRow {
  const conversationId = conversationOf.get(person.id) ?? null;
  const rows = conversationId ? byConversation.get(conversationId) ?? [] : [];
  const latest = rows[0] ?? null;
  const readAt = conversationId ? members.get(conversationId) ?? null : null;
  const unread = rows.filter((row) => row.sender_id !== viewerId && (readAt === null || row.created_at > readAt)).length;
  let preview = t('No messages yet');
  if (latest) {
    if (latest.deleted_at) preview = t('Message deleted');
    else preview = `${latest.sender_id === viewerId ? t('You: ') : ''}${latest.body === null && latest.video_path ? t('Video') : (latest.body ?? '').slice(0, 120)}`;
  } else if (person.status !== 'active') {
    preview = t('Not joined yet');
  }
  return {
    id: person.id,
    name: person.name,
    joined: person.status === 'active',
    lastAt: latest?.created_at ?? null,
    preview,
    unread,
  };
}

