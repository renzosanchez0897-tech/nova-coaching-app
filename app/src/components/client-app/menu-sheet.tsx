'use client';

import Link from 'next/link';
import { useState } from 'react';
import { signOut } from '@/app/_actions/auth';
import { BottomSheet } from './bottom-sheet';
import { Icon, type IconName } from './icons';
import { useT } from '#language';

// The ☰ menu: groups that open one at a time, and Sign out at the bottom. It lists only pages that exist, and none of
// the five tabs, so each page has one way in from here.
const GROUPS: { title: string; items: { href: string; label: string; icon: IconName }[] }[] = [
  {
    title: 'Resources',
    items: [{ href: '/app/labs', label: 'Labs and documents', icon: 'lab' }],
  },
  {
    title: 'Progress',
    items: [{ href: '/app/progress', label: 'Progress Photos', icon: 'photo' }],
  },
  {
    title: 'Account',
    items: [
      { href: '/app/settings', label: 'Settings', icon: 'settings' },
      { href: '/app/privacy', label: 'Privacy', icon: 'shield' },
      { href: '/app/notifications', label: 'Notifications', icon: 'bell' },
    ],
  },
];

export function MenuSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT();
  const [openGroup, setOpenGroup] = useState<string>(GROUPS[0].title);

  return (
    <BottomSheet open={open} onClose={onClose} title={t('Menu')} eyebrow={t('Menu')}>
      <div className="space-y-2">
        {GROUPS.map((group) => {
          const expanded = openGroup === group.title;
          const panelId = `menu-group-${group.title.toLowerCase()}`;
          return (
            <div key={group.title} className="client-card overflow-hidden !shadow-none">
              <button
                type="button"
                aria-expanded={expanded}
                aria-controls={panelId}
                onClick={() => setOpenGroup(expanded ? '' : group.title)}
                className="flex min-h-12 w-full items-center justify-between px-4 text-left font-semibold text-[var(--ink)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--brand)]"
              >
                {t(group.title)}
                <Icon name="chevronDown" size={18} className={`transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`} />
              </button>
              {expanded ? (
                <ul id={panelId} className="border-t border-[var(--card-line)] py-1">
                  {group.items.map((item) => (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        onClick={onClose}
                        className="flex min-h-12 items-center gap-3 px-4 text-[var(--ink-2)] hover:bg-[var(--brand-tint)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--brand)]"
                      >
                        <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--brand-tint)] text-[var(--brand-text)]">
                          <Icon name={item.icon} size={18} />
                        </span>
                        <span className="flex-1">{t(item.label)}</span>
                        <Icon name="chevronRight" size={16} className="text-[var(--ink-3)]" />
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          );
        })}
      </div>
      <form action={signOut} className="mt-4">
        <button
          type="submit"
          className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl text-sm font-semibold text-[color-mix(in_srgb,var(--bad-text)_80%,var(--ink-3))] hover:bg-[color-mix(in_srgb,var(--bad-text)_8%,transparent)] focus-visible:outline-2 focus-visible:outline-[var(--brand)]"
        >
          <Icon name="logout" size={18} />
          {t('Sign out')}
        </button>
      </form>
    </BottomSheet>
  );
}
