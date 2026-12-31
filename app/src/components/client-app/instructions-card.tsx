'use client';

import { useState } from 'react';
import { useT } from '#language';

// The coach's "Instructions for the client" from the meal plan template, at the top of the meal plan. Long instructions
// start folded to six lines, with a button to show all of them.
export function InstructionsCard({ text }: { text: string }) {
  const t = useT();
  const long = text.split('\n').length > 6 || text.length > 360;
  const [open, setOpen] = useState(false);

  return (
    <section aria-labelledby="instructions-title" className="client-card space-y-2 p-5">
      <p className="client-label">{t('From your coach')}</p>
      <h2 id="instructions-title" className="text-lg font-bold text-[var(--ink)]">
        {t('Instructions')}
      </h2>
      <p id="instructions-text" className={`whitespace-pre-line text-[15px] leading-relaxed text-[var(--ink-2)] ${long && !open ? 'line-clamp-6' : ''}`}>
        {text}
      </p>
      {long ? (
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          aria-controls="instructions-text"
          className="min-h-11 text-sm font-bold text-[var(--brand-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand)]"
        >
          {open ? t('Show less') : t('Show all')}
        </button>
      ) : null}
    </section>
  );
}
