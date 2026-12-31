'use client';

import { useState, useTransition } from 'react';
import { createDocumentLink } from '@/app/_actions/documents';
import { secondaryButtonClass } from '@/components/styles';
import { useT } from '#language';

// Asks the server for a link to this document, then starts the download. The server checks the share first.
export function DocumentDownloadButton({ documentId }: { documentId: string }) {
  const t = useT();
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onClick() {
    setMessage(null);
    startTransition(async () => {
      const result = await createDocumentLink(documentId);
      if (!result.ok) {
        setMessage(result.error);
        return;
      }
      const link = window.document.createElement('a');
      link.href = result.url;
      link.rel = 'noopener';
      window.document.body.appendChild(link);
      link.click();
      link.remove();
    });
  }

  return (
    <div className="space-y-1">
      <button type="button" onClick={onClick} disabled={pending} className={secondaryButtonClass}>
        {pending ? t('Preparing...') : t('Download')}
      </button>
      {message ? (
        <p role="alert" className="text-sm text-red-700">
          {t(message)}
        </p>
      ) : null}
    </div>
  );
}
