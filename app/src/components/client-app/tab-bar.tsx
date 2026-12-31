'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { appPathname } from '@/lib/client-view/paths';
import { Icon, type IconName } from './icons';
import { useT } from '#language';

// The floating bar with the four tabs. The active tab sits in a filled circle, in the primary colour.
// Each tab also owns the pages under it, so the tab stays lit on those pages.
const TABS: { href: string; label: string; icon: IconName; owns: string[] }[] = [
  { href: '/app/home', label: 'Home', icon: 'home', owns: ['/app/home'] },
  { href: '/app/plans', label: 'Plans', icon: 'plans', owns: ['/app/plans', '/app/workouts', '/app/diet', '/app/today'] },
  { href: '/app/checkin', label: 'Check-In', icon: 'checkin', owns: ['/app/checkin', '/app/daily-log', '/app/forms'] },
  { href: '/app/messages', label: 'Messages', icon: 'messages', owns: ['/app/messages'] },
];

function owns(pathname: string, prefixes: string[]): boolean {
  return prefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

function Badge({ count, label }: { count: number; label: string }) {
  if (count <= 0) return null;
  return (
    <span
      role="img"
      aria-label={label}
      className="absolute -right-2.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--brand-strong)] px-1 text-[11px] font-bold leading-none text-white ring-2 ring-[var(--tabbar)]"
    >
      {count > 99 ? '99+' : count}
    </span>
  );
}

export function TabBar({ unreadMessages }: { unreadMessages: number }) {
  const t = useT();
  const pathname = appPathname(usePathname());
  return (
    <nav aria-label={t('Main tabs')} className="fixed inset-x-0 bottom-0 z-40 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] print:hidden">
      <ul className="mx-auto grid max-w-xl grid-cols-4 gap-1 rounded-[30px] border border-[var(--card-line)] bg-[var(--tabbar)] p-1.5 shadow-[0_10px_30px_rgba(0,0,0,0.25)] backdrop-blur-xl">
        {TABS.map((tab) => {
          const active = owns(pathname, tab.owns);
          return (
            <li key={tab.href}>
              <Link
                href={tab.href}
                aria-current={active ? 'page' : undefined}
                className={`flex min-h-16 flex-col items-center justify-center gap-1 rounded-full text-[12px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-[var(--brand)] ${
                  active
                    ? 'border border-[var(--card-line)] bg-[var(--brand-tint)] text-[var(--brand-text)]'
                    : 'border border-transparent text-[var(--ink-2)] hover:text-[var(--ink)]'
                }`}
              >
                <span className="relative">
                  <Icon name={tab.icon} size={24} />
                  {tab.href === '/app/messages' ? (
                    <Badge count={unreadMessages} label={t('{0} unread {1}', unreadMessages, unreadMessages === 1 ? t('message') : t('messages'))} />
                  ) : null}
                </span>
                {t(tab.label)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
