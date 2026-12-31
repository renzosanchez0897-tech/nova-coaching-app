import { ChatLog } from '@/components/chat/chat-log';
import { SendMessageForm } from '@/components/send-message-form';
import { MarkNotificationsRead } from './mark-notifications-read';
import { MessageItem, type ThreadMessage } from '@/components/message-item';
import { isWithinEditWindow } from '@/lib/messages';
import { threadVideo } from '@/lib/message-video';
import { signThreadVideos } from '@/lib/message-video-files';
import { requireClient } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { getT } from '@/lib/language/server';

type MessageRow = {
  id: string;
  sender_id: string;
  body: string | null;
  created_at: string;
  edited_at: string | null;
  deleted_at: string | null;
  video_path: string | null;
  video_seconds: number | null;
};

// The client's one thread with their coach, drawn as a chat. The thread is opened, read and listed through row-level security.
export default async function ClientMessagesPage() {
  const t = await getT();
  const viewer = await requireClient();
  const supabase = await createClient();

  const { data: conversationId, error: openError } = await supabase.rpc('ensure_conversation', { p_client_id: viewer.clientId });
  if (openError || !conversationId) throw openError ?? new Error('The thread could not be opened.');
  const { error: readError } = await supabase.rpc('mark_conversation_read', { p_conversation_id: conversationId });
  if (readError) throw readError;

  const { data, error } = await supabase
    .from('messages')
    .select('id, sender_id, body, created_at, edited_at, deleted_at, video_path, video_seconds')
    .eq('conversation_id', conversationId)
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) throw error;
  const rows = ((data ?? []) as MessageRow[]).reverse();

  const now = new Date();
  const videoUrls = await signThreadVideos(supabase, rows, now);
  const items: ThreadMessage[] = rows.map((row) => {
    const own = row.sender_id === viewer.userId;
    return {
      id: row.id,
      label: own ? t('You') : t('Your coach'),
      own,
      body: row.body,
      createdAt: row.created_at,
      editedAt: row.edited_at,
      deletedAt: row.deleted_at,
      video: threadVideo(row, videoUrls, now),
      editable: !viewer.clientView && own && row.deleted_at === null && isWithinEditWindow(row.created_at, now),
    };
  });

  return (
    <section className="flex h-[calc(100dvh-10rem)] min-h-[32rem] flex-col overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface" aria-labelledby="thread-title">
      <header className="border-b border-line px-4 py-3">
        <h1 id="thread-title" className="text-lg font-semibold text-ink">
          {t('Messages')}
        </h1>
        <p className="text-sm text-muted">{t('With your coach')}</p>
      </header>
      <ChatLog count={items.length}>
        {items.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted">{t('No messages yet. Write to your coach below.')}</p>
        ) : (
          <ul className="flex flex-col py-3">
            {items.map((item) => (
              <MessageItem key={item.id} message={item} />
            ))}
          </ul>
        )}
      </ChatLog>
      <SendMessageForm />
      {viewer.clientView ? null : <MarkNotificationsRead />}
    </section>
  );
}
