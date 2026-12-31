'use client';

import { useEffect, useId, useRef, type PointerEvent, type ReactNode } from 'react';
import { Icon } from './icons';
import { useT } from '#language';

// A bottom sheet for every secondary action. It is a modal dialog, so focus stays inside it and Escape closes it.
// It slides up in 250 ms and closes on the ×, a tap on the backdrop, or a drag down on the handle.
export function BottomSheet({
  open,
  onClose,
  title,
  eyebrow,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  eyebrow?: string;
  children: ReactNode;
}) {
  const t = useT();
  const ref = useRef<HTMLDialogElement>(null);
  const drag = useRef<{ startY: number; dy: number } | null>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.style.transform = '';
      dialog.showModal();
    }
    if (!open && dialog.open) dialog.close();
  }, [open]);

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    drag.current = { startY: event.clientY, dy: 0 };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const dialog = ref.current;
    if (!drag.current || !dialog) return;
    drag.current.dy = Math.max(0, event.clientY - drag.current.startY);
    dialog.style.transform = `translateY(${drag.current.dy}px)`;
  }
  function onPointerUp() {
    const dialog = ref.current;
    const moved = drag.current?.dy ?? 0;
    drag.current = null;
    if (!dialog) return;
    if (moved > 90) onClose();
    else dialog.style.transform = '';
  }

  return (
    <dialog
      ref={ref}
      className="client-sheet"
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(event) => {
        // A click on the dialog itself (not its content) is a click on the backdrop.
        if (event.target === ref.current) onClose();
      }}
    >
      <div className="flex max-h-[88dvh] flex-col">
        <div
          className="flex cursor-grab touch-none justify-center pb-1 pt-3"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          <span aria-hidden="true" className="h-1.5 w-10 rounded-full bg-[var(--track)]" />
        </div>
        <div className="flex items-start justify-between gap-3 px-5 pb-3 pt-1">
          <div>
            {eyebrow ? <p className="client-label">{eyebrow}</p> : null}
            <h2 id={titleId} className="text-lg font-bold text-[var(--ink)]">
              {title}
            </h2>
          </div>
          <button
            type="button"
            data-view-ok
            onClick={onClose}
            aria-label={t('Close')}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--ink)_7%,transparent)] text-[var(--ink-2)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand)]"
          >
            <Icon name="close" size={18} />
          </button>
        </div>
        <div className="overflow-y-auto px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))]">{children}</div>
      </div>
    </dialog>
  );
}
