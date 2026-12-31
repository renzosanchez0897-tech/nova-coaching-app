'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { signOut } from '@/app/_actions/auth';
import { focusRing, monoLabel } from '@/components/ui/classes';
import type { NavGroup } from '@/lib/nav';
import { SIDEBAR_TEXTURE } from '@/components/sidebar-texture';
import { useT } from '#language';

// The client app's frame, with the same sidebar as the coach's: every menu item in groups, a greeting under the title,
// and sign out at the bottom. On a phone the sidebar opens from the Menu button and closes when a link is chosen.
// On a phone the four most used pages sit in a bar at the bottom; More opens the full menu.

const QUICK_LINKS = [
  { href: '/app/today', label: 'Today' },
  { href: '/app/checkin', label: 'Check-in' },
  { href: '/app/daily-log', label: 'Daily habits' },
  { href: '/app/messages', label: 'Messages' },
] as const;

function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function ClientShell({
  groups,
  greeting,
  unreadMessages = 0,
  children,
}: {
  groups: NavGroup[];
  greeting: string | null;
  unreadMessages?: number;
  children: ReactNode;
}) {
  const t = useT();
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const [closed, setClosed] = useState<Record<string, boolean>>({});

  return (
    <div className="min-h-dvh md:flex">
      <aside
        aria-label={t('Client navigation')}
        className={`${menuOpen ? 'fixed inset-y-0 left-0 z-50 flex' : 'hidden'} w-64 flex-col overflow-y-auto text-white md:sticky md:top-0 md:flex md:h-dvh md:w-60 md:shrink-0 print:hidden`}
        style={SIDEBAR_TEXTURE}
      >
        <div className="px-4 pb-2 pt-4">
          <div className="flex items-center justify-between">
            <p className="text-base font-semibold tracking-[0.3em] text-white">NOVA</p>
            <button
              type="button"
              onClick={() => setMenuOpen(false)}
              className={`min-h-11 rounded-md px-3 text-sm text-white/80 md:hidden ${focusRing}`}
            >
              {t('Close')}
            </button>
          </div>
          <p className="mt-1 text-sm text-teal-200">{greeting ? t('Welcome, {0}!', greeting) : t('Welcome!')}</p>
        </div>

        <nav aria-label={t('Client menu')} className="flex-1 space-y-4 px-2 pb-4">
          {groups.map((group) => {
            const isClosed = closed[group.title] === true;
            return (
              <div key={group.title}>
                <button
                  type="button"
                  aria-expanded={!isClosed}
                  onClick={() => setClosed((value) => ({ ...value, [group.title]: !isClosed }))}
                  className={`flex min-h-9 w-full items-center justify-between rounded-md px-2 text-left font-mono text-[11px] uppercase tracking-[0.12em] text-white/50 hover:text-white/80 ${focusRing}`}
                >
                  {t(group.title)}
                  <span aria-hidden="true">{isClosed ? '+' : '−'}</span>
                </button>
                {isClosed ? null : (
                  <ul className="mt-1 space-y-0.5">
                    {group.items.map((item) => {
                      const active = isActive(pathname, item.href);
                      return (
                        <li key={item.href}>
                          <Link
                            href={item.href}
                            aria-current={active ? 'page' : undefined}
                            onClick={() => setMenuOpen(false)}
                            className={`flex min-h-10 items-center gap-2 rounded-md px-3 text-sm ${
                              active ? 'bg-white/10 text-white' : 'text-white/70 hover:bg-white/5 hover:text-white'
                            } ${focusRing}`}
                          >
                            <span aria-hidden="true" className={`h-4 w-0.5 rounded ${active ? 'bg-accent' : 'bg-transparent'}`} />
                            {t(item.label)}
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            );
          })}
        </nav>

        <form action={signOut} className="px-2 pb-6">
          <button
            type="submit"
            className={`flex min-h-10 w-full items-center rounded-md px-3 text-left text-sm text-white/70 hover:bg-white/5 hover:text-white ${focusRing}`}
          >
            {t('Sign out')}
          </button>
        </form>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-neutral-200 bg-white px-4 py-3 print:hidden md:hidden">
          <button
            type="button"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen(true)}
            className={`min-h-11 rounded-md border border-neutral-300 bg-white px-3 text-sm font-medium text-neutral-900 ${focusRing}`}
          >
            {t('Menu')}
          </button>
          <p className={`${monoLabel} text-neutral-700`}>NOVA</p>
        </header>
        <main className="mx-auto w-full max-w-2xl flex-1 space-y-6 px-4 pb-28 pt-6 md:px-8 md:pb-6">{children}</main>
      </div>

      <nav
        aria-label={t('Quick menu')}
        className="fixed inset-x-0 bottom-0 z-30 bg-primary pb-[env(safe-area-inset-bottom)] print:hidden md:hidden"
      >
        <ul className="mx-auto grid max-w-2xl grid-cols-5">
          {QUICK_LINKS.map((item) => {
            const active = isActive(pathname, item.href);
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  className={`flex min-h-16 flex-col items-center justify-center px-1 text-sm text-white ${
                    active ? 'font-semibold' : 'font-medium'
                  } ${focusRing}`}
                >
                  <span aria-hidden="true" className={`mb-1 h-1 w-8 rounded-full ${active ? 'bg-turquoise' : 'bg-transparent'}`} />
                  <span className="relative">
                    {t(item.label)}
                    {item.href === '/app/messages' && unreadMessages > 0 ? (
                      <span
                        role="img"
                        aria-label={t('{0} unread {1}', unreadMessages, unreadMessages === 1 ? t('message') : t('messages'))}
                        className="absolute -right-2.5 -top-1 h-2.5 w-2.5 rounded-full bg-red-500 ring-2 ring-primary"
                      />
                    ) : null}
                  </span>
                </Link>
              </li>
            );
          })}
          <li>
            <button
              type="button"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen(true)}
              className={`flex min-h-16 w-full flex-col items-center justify-center px-1 text-sm font-medium text-white ${focusRing}`}
            >
              <span aria-hidden="true" className="mb-1 h-1 w-8 rounded-full bg-transparent" />
              {t('More')}
            </button>
          </li>
        </ul>
      </nav>
    </div>
  );
}
