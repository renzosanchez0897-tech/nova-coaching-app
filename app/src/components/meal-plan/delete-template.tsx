'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { deleteMealPlanTemplate } from '@/app/_actions/meal-plans';
import { linkClass, secondaryButtonClass } from '@/components/styles';
import { useT } from '#language';

// Deleting a template asks first. The row is removed for good, and clients already given the plan keep their own copy.
export function DeleteTemplateButton({ id, name }: { id: string; name: string }) {
  const t = useT();
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!asking) {
    return (
      <button type="button" className={`${linkClass} text-sm`} onClick={() => setAsking(true)}>
        {t('Delete {0}', name)}
      </button>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2 text-sm" role="group" aria-label={t('Delete {0}', name)}>
      <span className="text-neutral-900">{t('Delete “{0}”? This cannot be undone.', name)}</span>
      <button
        type="button"
        disabled={busy}
        className="rounded-md bg-red-700 px-3 py-1.5 font-medium text-white disabled:opacity-60"
        onClick={async () => {
          setBusy(true);
          const result = await deleteMealPlanTemplate(id);
          setBusy(false);
          if (!result.ok) {
            setError(result.error);
            return;
          }
          router.refresh();
        }}
      >
        {busy ? t('Deleting…') : t('Delete plan')}
      </button>
      <button type="button" className={secondaryButtonClass} onClick={() => setAsking(false)}>
        {t('Keep it')}
      </button>
      {error ? (
        <span role="alert" className="text-red-700">
          {t(error)}
        </span>
      ) : null}
    </div>
  );
}
