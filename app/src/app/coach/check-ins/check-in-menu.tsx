'use client';

import Link from 'next/link';
import { useActionState, useRef, useState } from 'react';
import { deleteCheckIn } from '@/app/_actions/check-in-edit';
import { secondaryButtonClass } from '@/components/styles';
import { FloatingMenu } from '@/components/ui/floating-menu';
import type { FormState } from '@/lib/form-state';
import { useT } from '#language';

// The "..." menu on a check-in: edit its answers, or delete it. Delete asks in the page itself ("Yes, delete" or
// "Cancel"), not in a browser pop-up, so it works in every browser window, including the built-in panel.
export function CheckInMenu({ id }: { id: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [state, formAction, pending] = useActionState<FormState, FormData>(deleteCheckIn, null);
  const menuButton = useRef<HTMLButtonElement>(null);

  return (
    <div>
      <button
        ref={menuButton}
        type="button"
        aria-label={t('More actions for this check-in')}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          setOpen((current) => !current);
          setConfirming(false);
        }}
        className={`${secondaryButtonClass} min-h-11 min-w-11 px-3 text-lg leading-none`}
      >
        ...
      </button>
      <FloatingMenu
        open={open}
        onClose={() => {
          setOpen(false);
          setConfirming(false);
        }}
        anchorRef={menuButton}
        label={t('Check-in actions')}
        className="w-56 space-y-1 p-1"
      >
        <Link role="menuitem" href={`/coach/check-ins/${id}/edit`} className="block rounded-md px-3 py-2 text-sm text-neutral-900 hover:bg-neutral-100">
          {t('Edit answers')}
        </Link>
        {confirming ? (
          <form action={formAction} className="space-y-2 p-2">
            <input type="hidden" name="id" value={id} />
            <p className="text-sm text-neutral-900">{t('Delete this check-in, its answers and its photos for good?')}</p>
            <div className="flex flex-wrap gap-2">
              <button type="submit" disabled={pending} className="min-h-11 rounded-md bg-bad px-3 text-sm font-medium text-white disabled:opacity-60">
                {pending ? t('Deleting...') : t('Yes, delete')}
              </button>
              <button type="button" onClick={() => setConfirming(false)} className={`${secondaryButtonClass} min-h-11 px-3 text-sm`}>
                {t('Cancel')}
              </button>
            </div>
          </form>
        ) : (
          <button
            type="button"
            role="menuitem"
            onClick={() => setConfirming(true)}
            className="block w-full rounded-md px-3 py-2 text-left text-sm text-bad hover:bg-neutral-100"
          >
            {t('Delete check-in')}
          </button>
        )}
      </FloatingMenu>
      {state?.error ? (
        <p role="alert" className="mt-1 max-w-56 text-sm text-red-700">
          {t(state.error)}
        </p>
      ) : null}
    </div>
  );
}
