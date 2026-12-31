'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, useSyncExternalStore, type ReactNode } from 'react';
import { signOut } from '@/app/_actions/auth';
import { focusRing, monoLabel } from '@/components/ui/classes';
import type { NavGroup } from '@/lib/nav';
import { useRecorderStatus } from '@/components/recorder/recorder-provider';
import { CommandSearch } from './command-search';
import { QuickTools } from './quick-tools';
import { useT } from '#language';

// The coach app's frame: a teal sidebar in groups, a top bar with search, and the page. On a phone the sidebar opens
// from the Menu button and closes when a link is chosen.

function isActive(pathname: string, href: string): boolean {
  if (href === '/coach') return pathname === '/coach';
  return pathname === href || pathname.startsWith(`${href}/`);
}

// The builders need the full width for their side panels: workouts and programs, meal plans, and a client's
// Nutrition, Training and Check-ins tabs. Everything under /coach/templates/ is a builder; the Templates page itself
// keeps the narrower column, like every other page.
const CLIENT_BUILDER_TABS = /^\/coach\/clients\/[^/]+\/(nutrition|training|check-ins)(\/|$)/;

function usesFullWidth(pathname: string): boolean {
  return (
    isActive(pathname, '/coach/workouts') ||
    pathname.startsWith('/coach/templates/') ||
    CLIENT_BUILDER_TABS.test(pathname)
  );
}

// The date is read on the device only. The server renders nothing, so the two never disagree.
const noSubscribe = () => () => undefined;
function todayOnDevice(locale: string | undefined): string {
  return new Date().toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' });
}

function TodayLabel() {
  const { deviceLocale } = useT();
  const label = useSyncExternalStore(noSubscribe, () => todayOnDevice(deviceLocale), () => '');
  return label ? <span className="hidden text-sm text-muted lg:inline">{label}</span> : null;
}

export function CoachShell({
  groups,
  greeting,
  children,
}: {
  groups: NavGroup[];
  greeting: string | null;
  children: ReactNode;
}) {
  const t = useT();
  const pathname = usePathname();
  const wideMain = usesFullWidth(pathname);
  const [menuOpen, setMenuOpen] = useState(false);
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const recorderStatus = useRecorderStatus();

  return (
    <div className="coach-app min-h-dvh md:flex">
      <aside
        aria-label={t('Coach navigation')}
        className={`coach-sidebar ${menuOpen ? 'fixed inset-y-0 left-0 z-50 flex shadow-2xl shadow-black/40' : 'hidden'} w-64 flex-col overflow-y-auto border-r border-white/10 text-white md:sticky md:top-0 md:flex md:h-dvh md:w-60 md:shrink-0 print:hidden`}
      >
        <div className="px-4 pb-2 pt-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/brand/nova-mark.svg" alt="" width={32} height={32} className="h-8 w-8 brightness-175 saturate-110" />
              <p className="text-base font-semibold tracking-[0.3em] text-white">NOVA</p>
            </div>
            <button
              type="button"
              onClick={() => setMenuOpen(false)}
              className={`min-h-11 rounded-md px-3 text-sm text-white md:hidden ${focusRing}`}
            >
              {t('Close')}
            </button>
          </div>
          <p className="mt-1 text-sm text-teal-200">{greeting ? t('Welcome, {0}!', greeting) : t('Welcome!')}</p>
        </div>
        <nav className="flex-1 space-y-4 px-2 pb-40">
          {groups.map((group) => {
            const isClosed = closed[group.title] === true;
            return (
              <div key={group.title}>
                <button
                  type="button"
                  aria-expanded={!isClosed}
                  onClick={() => setClosed((value) => ({ ...value, [group.title]: !isClosed }))}
                  className={`flex min-h-9 w-full items-center justify-between rounded-md px-2 text-left font-mono text-[11px] uppercase tracking-[0.12em] text-white/90 hover:text-white ${focusRing}`}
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
                            className={`flex min-h-10 items-center gap-2.5 rounded-md px-3 text-sm transition-colors ${
                              active ? 'bg-white/10 text-white ring-1 ring-inset ring-white/15' : 'text-white/95 hover:bg-white/5 hover:text-white'
                            } ${focusRing}`}
                          >
                            <span aria-hidden="true" className={`h-5 w-1 rounded-full ${active ? 'bg-accent' : 'bg-transparent'}`} />
                            {t(item.label)}
                            {item.phase ? <span className="ml-auto text-[10px] text-white/90">{t('soon')}</span> : null}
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
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex flex-wrap items-center gap-3 border-b border-line bg-canvas/95 px-4 py-3 backdrop-blur print:hidden md:px-8">
          <button
            type="button"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen(true)}
            className={`min-h-11 rounded-md border border-line bg-surface px-3 text-sm font-medium md:hidden ${focusRing}`}
          >
            {t('Menu')}
          </button>
          <CommandSearch />
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <TodayLabel />
            <Link href="/coach/settings" className={`${monoLabel} inline-flex min-h-11 items-center rounded-md px-2 hover:text-ink ${focusRing}`}>
              {t('Help')}
            </Link>
            <Link
              href="/coach/calendar"
              className={`inline-flex min-h-11 items-center rounded-[var(--radius-control)] border border-line bg-surface px-3 text-sm font-medium text-ink hover:bg-canvas ${focusRing}`}
            >
              {t('New session')}
            </Link>
            <Link
              href="/coach#add-title"
              className={`inline-flex min-h-11 items-center rounded-[var(--radius-control)] bg-accent px-3 text-sm font-semibold text-white hover:brightness-95 ${focusRing}`}
            >
              {t('Add client')}
            </Link>
            <form
              action={signOut}
              onSubmit={(event) => {
                // Signing out leaves the coach pages, which ends a recording and loses one not sent yet.
                if (recorderStatus !== 'idle' && !window.confirm(t('Signing out stops the recording and throws it away. Sign out anyway?'))) {
                  event.preventDefault();
                }
              }}
            >
              <button
                type="submit"
                className={`inline-flex min-h-11 items-center rounded-[var(--radius-control)] px-3 text-sm text-muted hover:bg-canvas hover:text-ink ${focusRing}`}
              >
                {t('Sign out')}
              </button>
            </form>
          </div>
        </header>
        <main className={`mx-auto w-full ${wideMain ? 'max-w-none' : 'max-w-5xl'} flex-1 space-y-8 px-4 py-6 pb-28 md:px-8`}>{children}</main>
      </div>

      <QuickTools />
    </div>
  );
}
