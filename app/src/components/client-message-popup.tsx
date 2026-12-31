import { dismissNotifications, openMessageNotification } from '@/app/app/_actions/notifications';
import { buttonClass, secondaryButtonClass } from '@/components/styles';
import { useT } from '#language';

// The pop-up for a new message from the coach. It stays until the client opens it or closes it.
export function ClientMessagePopup({ note }: { note: { id: string; title: string; body: string | null } }) {
  const t = useT();
  return (
    <div
      role="alertdialog"
      aria-labelledby="coach-note-title"
      aria-describedby="coach-note-body"
      className="fixed inset-x-4 top-4 z-50 mx-auto max-w-md rounded-xl border border-teal-300/40 bg-[#0f424b]/95 p-4 text-neutral-100 shadow-2xl backdrop-blur"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <p id="coach-note-title" className="font-semibold text-white">
            {t(note.title)}
          </p>
          {note.body ? (
            <p id="coach-note-body" className="text-sm text-teal-100">
              {note.body}
            </p>
          ) : null}
        </div>
        <form action={dismissNotifications}>
          <input type="hidden" name="id" value={note.id} />
          <button type="submit" aria-label={t('Close')} className={`${secondaryButtonClass} px-3`}>
            ×
          </button>
        </form>
      </div>
      <form action={openMessageNotification} className="mt-3 flex justify-end">
        <input type="hidden" name="id" value={note.id} />
        <button type="submit" className={buttonClass}>
          {t('Open messages')}
        </button>
      </form>
    </div>
  );
}
