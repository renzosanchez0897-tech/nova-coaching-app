'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { removeLabUpload, viewLabUpload } from '@/app/_actions/labs';
import { secondaryButtonClass } from '@/components/styles';
import { useT } from '#language';

// Opens one uploaded file in a new tab. The link is made on the server, for a few minutes, and only for someone allowed to
// read the file.
export function OpenUploadButton({ uploadId, title }: { uploadId: string; title: string }) {
  const t = useT();
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onClick() {
    setMessage(null);
    startTransition(async () => {
      const result = await viewLabUpload(uploadId);
      if (!result.ok) {
        setMessage(result.message);
        return;
      }
      const link = window.document.createElement('a');
      link.href = result.url;
      link.target = '_blank';
      link.rel = 'noopener';
      window.document.body.appendChild(link);
      link.click();
      link.remove();
    });
  }

  return (
    <div className="space-y-1">
      <button type="button" onClick={onClick} disabled={pending} aria-label={t('Open {0}', title)} className={secondaryButtonClass}>
        {pending ? t('Opening…') : t('Open|button')}
      </button>
      {message ? (
        <p role="alert" className="text-sm text-red-700">
          {t(message)}
        </p>
      ) : null}
    </div>
  );
}

// The client removes one of their own uploads. A second click confirms it; the file cannot be brought back.
export function RemoveUploadButton({ uploadId, title }: { uploadId: string; title: string }) {
  const t = useT();
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    setMessage(null);
    const result = await removeLabUpload(uploadId);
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
      <button type="button" onClick={() => setConfirming(true)} aria-label={t('Remove {0}', title)} className={secondaryButtonClass}>
        {t('Remove')}
      </button>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-neutral-900">{t('Remove this file? It cannot be brought back.')}</span>
      <button
        type="button"
        onClick={remove}
        disabled={busy}
        className="rounded-lg bg-red-700 px-3 py-1.5 font-medium text-white disabled:opacity-60"
      >
        {busy ? t('Removing…') : t('Yes, remove')}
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
