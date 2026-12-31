'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { deleteWorkoutTemplate, duplicateWorkoutTemplate } from '@/app/_actions/workout-templates';
import { LocalTime } from '@/components/local-time';
import { cardClass, secondaryButtonClass } from '@/components/styles';
import { AssignDialog, type AssignableDay } from './assign-dialog';
import { useT } from '#language';

export type TemplateSummary = {
  id: string;
  name: string;
  updatedAt: string;
  dayCount: number;
  days: AssignableDay[];
};

// One program on the list: its size, when it was last edited, and what the coach can do with it.
export function TemplateCard({
  template,
  roster,
  today,
  highlighted,
}: {
  template: TemplateSummary;
  roster: { id: string; name: string }[];
  today: string;
  highlighted: boolean;
}) {
  const t = useT();
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [copying, setCopying] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);

  async function duplicate() {
    setCopying(true);
    setCopyError(null);
    const result = await duplicateWorkoutTemplate(template.id).catch(() => ({
      ok: false as const,
      error: 'The program could not be copied. Try again.',
    }));
    if (!result.ok) {
      setCopying(false);
      setCopyError(result.error);
      return;
    }
    // Stays busy while the copy opens, so a second click cannot make a second copy.
    router.push(`/coach/templates/${result.id}`);
  }

  return (
    <li className={`${cardClass} space-y-3 ${highlighted ? 'ring-2 ring-primary' : ''}`} id={`template-${template.id}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-base font-semibold text-neutral-900">{template.name}</h3>
        <p className="text-sm text-neutral-700">
          {template.dayCount} {template.dayCount === 1 ? t('day') : t('days')}
        </p>
      </div>
      <p className="text-sm text-neutral-700">
        {t('Last edited')} <LocalTime iso={template.updatedAt} />
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Link href={`/coach/templates/${template.id}`} className={`${secondaryButtonClass} no-underline`}>
          {t('Edit')}
        </Link>
        <AssignDialog templateId={template.id} templateName={template.name} days={template.days} roster={roster} today={today} />
        <button type="button" disabled={copying} onClick={duplicate} className={`${secondaryButtonClass} disabled:opacity-60`}>
          {copying ? t('Duplicating…') : t('Duplicate')}
        </button>
        {confirming ? (
          <form action={deleteWorkoutTemplate} className="flex flex-wrap items-center gap-2 text-sm">
            <input type="hidden" name="id" value={template.id} />
            <span className="text-neutral-900">{t('Delete this program? Clients keep the workouts already given.')}</span>
            <button type="submit" className="inline-flex min-h-11 items-center rounded-md bg-red-700 px-4 font-medium text-white">
              {t('Yes, delete')}
            </button>
            <button type="button" onClick={() => setConfirming(false)} className={secondaryButtonClass}>
              {t('Keep it')}
            </button>
          </form>
        ) : (
          <button type="button" onClick={() => setConfirming(true)} className={`${secondaryButtonClass} text-red-700`}>
            {t('Delete')}
          </button>
        )}
      </div>
      {copyError ? (
        <p role="alert" className="text-sm text-red-700">
          {t(copyError)}
        </p>
      ) : null}
    </li>
  );
}
