'use client';

import { useState, useTransition } from 'react';
import { exportClientData, exportMyData } from '@/app/_actions/privacy';
import { saveTextFile } from '@/lib/download';
import { secondaryButtonClass } from './styles';
import { useT } from '#language';

// Downloads JSON. With a clientId it exports that client (coach). Without one it exports the signed-in client's own data.
export function ExportDataButton({ clientId }: { clientId?: string }) {
  const t = useT();
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onClick() {
    setMessage(null);
    startTransition(async () => {
      const result = clientId ? await exportClientData(clientId) : await exportMyData();
      if (result.ok) {
        saveTextFile(result.filename, result.json);
        setMessage('The file is downloading. This export is recorded in the audit log.');
      } else {
        setMessage(result.error);
      }
    });
  }

  return (
    <div className="space-y-2">
      <button type="button" onClick={onClick} disabled={pending} className={secondaryButtonClass}>
        {pending ? t('Preparing...') : clientId ? t('Export data') : t('Export my data')}
      </button>
      {message ? (
        <p role="status" className="text-sm text-neutral-800">
          {t(message)}
        </p>
      ) : null}
    </div>
  );
}
