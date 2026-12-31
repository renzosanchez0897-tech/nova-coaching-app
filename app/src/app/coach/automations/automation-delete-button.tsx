'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { deleteAutomation } from '@/app/_actions/automations';
import { secondaryButtonClass } from '@/components/styles';
import { useT } from '#language';

// The coach deletes one automation. A second click confirms it, and the automation cannot be brought back.
export function DeleteAutomationButton({ automationId, name }: { automationId: string; name: string }) {
  const t = useT();
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    setMessage(null);
    const result = await deleteAutomation(automationId);
    setBusy(false);
    if (!result.ok) {
      setMessage(result.message);
      return;
    }
    setConfirming(false);
    router.refresh();
  }

  if (!confirming) {
    return (
      <button type="button" onClick={() => setConfirming(true)} aria-label={t('Delete {0}', name)} className={secondaryButtonClass}>
        {t('Delete')}
      </button>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-neutral-900">{t('Delete this automation? It cannot be brought back.')}</span>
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
          setMessage(null);
        }}
        disabled={busy}
        className={secondaryButtonClass}
      >
        {t('Keep it')}
      </button>
      {message ? (
        <span role="alert" className="w-full text-red-700">
          {t(message)}
        </span>
      ) : null}
    </div>
  );
}
