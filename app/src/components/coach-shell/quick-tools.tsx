'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { cardSurface, focusRing, monoLabel } from '@/components/ui/classes';
import { useT } from '#language';

type Tool = { label: string; href?: string; note?: string };

// The floating tools at the bottom left. Items that a later phase builds say so.
const TOOLS: Tool[] = [
  { label: 'Quick message', href: '/coach/messages', note: 'Messages arrive in build phase 7.' },
  { label: 'Today', href: '/coach' },
  { label: 'Client snapshot', href: '/coach', note: 'Open a client from the list.' },
  { label: 'Help and support', note: 'Help guides arrive in build phase 16.' },
  { label: 'Report a bug', note: 'Bug reports arrive in build phase 16.' },
];

export function QuickTools() {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  return (
    <div className="fixed bottom-4 left-4 z-40 flex flex-col items-start gap-2 print:hidden">
      {open ? (
        <div role="menu" aria-label={t('Quick tools')} className={`${cardSurface} w-64 space-y-1 p-2 shadow-lg`}>
          <p className={`${monoLabel} px-2 py-1`}>{t('Quick tools')}</p>
          {TOOLS.map((tool) =>
            tool.href ? (
              <Link
                key={tool.label}
                role="menuitem"
                href={tool.href}
                onClick={() => setOpen(false)}
                className={`block min-h-11 rounded-md px-2 py-2 text-sm text-ink hover:bg-canvas ${focusRing}`}
              >
                {t(tool.label)}
              </Link>
            ) : (
              <button
                key={tool.label}
                type="button"
                role="menuitem"
                onClick={() => setNote(tool.note ?? null)}
                className={`block min-h-11 w-full rounded-md px-2 py-2 text-left text-sm text-ink hover:bg-canvas ${focusRing}`}
              >
                {t(tool.label)}
              </button>
            ),
          )}
          {note ? <p className="px-2 pb-1 text-xs text-muted">{t(note)}</p> : null}
        </div>
      ) : null}
      <Button className="border border-white/30 shadow-lg" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        {t('Quick tools')}
      </Button>
    </div>
  );
}
