'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { CLIENT_TAB_GROUPS, clientTabHref } from '@/lib/clients/tabs';
import { focusRing } from '@/components/ui/classes';
import { useT } from '#language';

// The tab bar of one client's profile. Each tab is a route, so a link can open it and the browser's back button works.
export function ClientTabs({ clientId }: { clientId: string }) {
  const t = useT();
  const pathname = usePathname();
  return (
    <nav aria-label={t('Client sections')} className="print:hidden space-y-3">
      {CLIENT_TAB_GROUPS.map((group) => (
        <div key={group.label} className="flex flex-wrap items-center gap-2">
          <span className="w-24 font-mono text-[11px] uppercase tracking-[0.12em] text-muted">{t(group.label)}</span>
          <ul className="flex flex-wrap gap-1.5">
            {group.tabs.map((tab) => {
              const href = clientTabHref(clientId, tab.slug);
              const current = pathname === href;
              return (
                <li key={tab.slug || 'overview'}>
                  <Link
                    href={href}
                    aria-current={current ? 'page' : undefined}
                    className={`inline-flex min-h-9 items-center rounded-[var(--radius-chip)] border px-3 text-sm font-medium ${
                      current ? 'border-accent bg-accent-soft text-accent' : 'border-line bg-surface text-ink hover:bg-canvas'
                    } ${focusRing}`}
                  >
                    {t(tab.label)}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}
