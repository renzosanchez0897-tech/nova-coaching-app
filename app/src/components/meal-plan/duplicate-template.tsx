'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { duplicateMealPlanTemplate } from '@/app/_actions/meal-plans';
import { linkClass } from '@/components/styles';
import { useT } from '#language';

// Copies a template and opens the copy in the builder, where the coach renames it for another client.
export function DuplicateTemplateButton({ id, name }: { id: string; name: string }) {
  const t = useT();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function duplicate() {
    setBusy(true);
    setError(null);
    const result = await duplicateMealPlanTemplate(id).catch(() => ({ ok: false as const, error: 'The plan could not be copied. Try again.' }));
    if (!result.ok) {
      setBusy(false);
      setError(result.error);
      return;
    }
    // Stays busy while the copy opens, so a second click cannot make a second copy.
    router.push(`/coach/templates/meal-plans/${result.id}`);
  }

  return (
    <>
      <button type="button" disabled={busy} className={`${linkClass} text-sm disabled:opacity-60`} onClick={duplicate} aria-label={t('Duplicate {0}', name)}>
        {busy ? t('Duplicating…') : t('Duplicate')}
      </button>
      {error ? (
        <span role="alert" className="text-sm text-red-700">
          {t(error)}
        </span>
      ) : null}
    </>
  );
}
