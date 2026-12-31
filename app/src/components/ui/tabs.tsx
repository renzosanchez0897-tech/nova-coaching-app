'use client';

import { useState, type ReactNode } from 'react';
import { focusRing } from './classes';
import { useT } from '#language';

export type TabItem = { id: string; label: string; content: ReactNode };

// Tabs with the panel under them. The first tab is open until another is chosen.
export function Tabs({ tabs, label }: { tabs: TabItem[]; label: string }) {
  const t = useT();
  const [active, setActive] = useState(tabs[0]?.id ?? '');
  const current = tabs.find((tab) => tab.id === active) ?? tabs[0];
  return (
    <div className="space-y-4">
      <div role="tablist" aria-label={label} className="flex flex-wrap gap-2 border-b border-line">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`tab-${tab.id}`}
            aria-selected={tab.id === current?.id}
            aria-controls={`panel-${tab.id}`}
            onClick={() => setActive(tab.id)}
            className={`-mb-px min-h-11 border-b-2 px-3 text-sm font-medium ${
              tab.id === current?.id ? 'border-accent text-ink' : 'border-transparent text-muted hover:text-ink'
            } ${focusRing}`}
          >
            {t(tab.label)}
          </button>
        ))}
      </div>
      {current ? (
        <div role="tabpanel" id={`panel-${current.id}`} aria-labelledby={`tab-${current.id}`}>
          {current.content}
        </div>
      ) : null}
    </div>
  );
}
