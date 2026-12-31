'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { deleteForm } from '@/app/_actions/forms';
import { useT } from '#language';

// Deletes one form the coach made. The first click asks for a confirmation in place: the form, its questions and every
// client's assignment of it go, and that cannot be undone.
export function DeleteFormButton({ formId, title }: { formId: string; title: string }) {
  const t = useT();
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    setError(null);
    const result = await deleteForm(formId);
    setBusy(false);
    if (result?.error) {
      setError(result.error);
      return;
    }
    setConfirming(false);
    router.refresh();
  }

  if (!confirming) {
    return (
      <button
        type="button"
        onClick={() => setConfirming(true)}
        aria-label={t('Delete {0}', title)}
        className="rounded-lg px-3 py-1.5 text-sm font-medium text-red-700 ring-1 ring-red-300 hover:bg-red-50"
      >
        {t('Delete')}
      </button>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-neutral-900">
        {t('Delete “{0}”? Clients given it lose it. This cannot be undone.', title)}
      </span>
      <button
        type="button"
        onClick={remove}
        disabled={busy}
        className="rounded-lg bg-red-700 px-3 py-1.5 font-medium text-white disabled:opacity-60"
      >
        {busy ? t('Deleting…') : t('Yes, delete')}
      </button>
      <button
        type="button"
        onClick={() => {
          setConfirming(false);
          setError(null);
        }}
        disabled={busy}
        className="rounded-lg px-3 py-1.5 ring-1 ring-neutral-300 disabled:opacity-60"
      >
        {t('Keep it')}
      </button>
      {error ? (
        <span role="alert" className="w-full text-red-700">
          {t(error)}
        </span>
      ) : null}
    </div>
  );
}
