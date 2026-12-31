'use client';

import { useState, useTransition } from 'react';
import { rollbackImportBatch } from '@/app/_actions/import';
import { secondaryButtonClass } from '@/components/styles';
import { useT } from '#language';

// A rollback asks first. It removes the rows the import created and the photos it stored. Rows it updated stay.
export function RollbackBatch({ batchId, source }: { batchId: string; source: string }) {
  const t = useT();
  const [asking, setAsking] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (!asking) {
    return (
      <button type="button" className={secondaryButtonClass} onClick={() => setAsking(true)}>
        {t('Roll back')}
      </button>
    );
  }
  return (
    <div className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3">
      <p className="text-sm text-amber-900">
        {t('Roll back the import "{0}"? It removes the rows this import created and the photos it stored. Rows it changed stay as they are.', source)}
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={secondaryButtonClass}
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              const result = await rollbackImportBatch(batchId);
              setMessage(result.ok ? `Rolled back. Photos removed: ${result.photosRemoved}.` : result.message);
              setAsking(false);
            })
          }
        >
          {t('Yes, roll back')}
        </button>
        <button type="button" className={secondaryButtonClass} onClick={() => setAsking(false)}>
          {t('Cancel')}
        </button>
      </div>
      {message ? <p role="status" className="text-sm text-amber-900">{t(message)}</p> : null}
    </div>
  );
}
