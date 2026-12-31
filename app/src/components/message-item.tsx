'use client';

import { useActionState, useEffect } from 'react';
import { deleteMessage, editMessage } from '@/app/_actions/messages';
import { FormMessages } from '@/components/form-messages';
import { LocalTime } from '@/components/local-time';
import { RecordedVideo } from '@/components/recorded-video';
import { SubmitButton } from '@/components/submit-button';
import { focusRing } from '@/components/ui/classes';
import { formatClock, type ThreadVideo } from '@/lib/message-video';
import { useT } from '#language';

export type ThreadMessage = {
  id: string;
  label: string;
  // True when the viewer sent it. Own messages sit on the right, in the accent colour.
  own: boolean;
  body: string | null;
  createdAt: string;
  editedAt: string | null;
  deletedAt: string | null;
  // A screen recording from the coach, with or without words. Null or missing for a written message.
  video?: ThreadVideo | null;
  // Set on the server: the viewer sent this message and it is still inside the 15-minute window.
  editable: boolean;
};

const editFieldClass = `w-full rounded-[var(--radius-control)] border border-line bg-surface px-3 py-2 text-sm text-ink ${focusRing}`;

// One message in a thread, drawn as a chat bubble. The sender can edit or delete it while editable. The server checks the
// window again.
export function MessageItem({ message, onChanged }: { message: ThreadMessage; onChanged?: () => void }) {
  const t = useT();
  const [editState, editAction] = useActionState(editMessage, null);
  const [deleteState, deleteAction] = useActionState(deleteMessage, null);
  // Tell the chat panel when an edit or a delete goes through, so it reloads the thread.
  useEffect(() => {
    if (editState?.message || deleteState?.message) onChanged?.();
  }, [editState, deleteState, onChanged]);
  const deleted = message.deletedAt !== null;
  const alignment = message.own ? 'items-end' : 'items-start';
  const bubble = message.own
    ? 'rounded-2xl rounded-br-sm bg-accent text-white'
    : 'rounded-2xl rounded-bl-sm border border-line bg-surface text-ink';

  return (
    <li className={`flex flex-col gap-1 px-4 py-1.5 ${alignment}`}>
      <p className="px-1 text-xs text-muted">
        {message.own ? <span className="font-medium text-ink">{t('Sent ·')} </span> : <span className="font-medium text-ink">{t(message.label)} · </span>}
        <LocalTime iso={message.createdAt} />
        {message.editedAt && !deleted ? ` ${t('· edited')}` : ''}
      </p>
      <div className={`max-w-[80%] whitespace-pre-wrap break-words px-3.5 py-2 text-sm md:max-w-[65%] ${bubble}`}>
        {deleted ? <span className="italic opacity-80">{t('This message was deleted.')}</span> : null}
        {!deleted && message.video ? <MessageVideo video={message.video} /> : null}
        {!deleted && message.body ? <span className={message.video ? 'mt-2 block' : undefined}>{message.body}</span> : null}
      </div>
      {message.editable && !deleted ? (
        <div className="flex flex-col gap-1 px-1">
          <details>
            <summary className="cursor-pointer text-xs text-muted underline">{t('Edit')}</summary>
            <form action={editAction} className="mt-2 space-y-2">
              <input type="hidden" name="messageId" value={message.id} />
              <textarea name="body" rows={3} defaultValue={message.body ?? ''} aria-label={t('Edit message')} className={editFieldClass} />
              <FormMessages state={editState} />
              <SubmitButton label={t('Save change')} pendingLabel={t('Saving...')} variant="secondary" />
            </form>
          </details>
          <form action={deleteAction}>
            <input type="hidden" name="messageId" value={message.id} />
            <FormMessages state={deleteState} />
            <button type="submit" className={`text-xs text-muted underline ${focusRing}`}>
              {t('Delete message')}
            </button>
          </form>
        </div>
      ) : null}
    </li>
  );
}

// The video in a bubble: the player, and how long it is. After 14 days the file is gone and the bubble says so.
function MessageVideo({ video }: { video: ThreadVideo }) {
  const t = useT();
  if (video.expired) return <span className="italic opacity-80">{t('This video has expired. Videos are kept for 14 days.')}</span>;
  if (!video.url) return <span className="italic opacity-80">{t('This video could not be loaded. Open the messages again.')}</span>;
  return (
    <span className="block w-[min(22rem,70vw)] space-y-1">
      <RecordedVideo src={video.url} label={t('Video message')} />
      <span className="block text-xs opacity-80">{t('Video · {0}', formatClock(video.seconds))}</span>
    </span>
  );
}
