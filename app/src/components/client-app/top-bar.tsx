'use client';

import Link from 'next/link';
import { Icon, type IconName } from './icons';
import { THEME_LABEL, nextTheme, type ClientTheme } from './theme';
import { useT } from '#language';

const THEME_ICON: Record<ClientTheme, IconName> = { light: 'sun', system: 'system', dark: 'moon' };

const roundButton =
  'relative flex h-12 w-12 items-center justify-center rounded-full border border-white/25 bg-white/15 text-white shadow-[0_4px_14px_rgba(0,0,0,0.18)] backdrop-blur-sm transition-colors hover:bg-white/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';

// The bar over the hero on every page: the menu, the NOVA name, the bell with its unread count, and the theme button.
export function TopBar({
  unreadNotifications,
  theme,
  onTheme,
  onMenu,
  menuOpen,
}: {
  unreadNotifications: number;
  theme: ClientTheme;
  onTheme: (theme: ClientTheme) => void;
  onMenu: () => void;
  menuOpen: boolean;
}) {
  const t = useT();
  const next = nextTheme(theme);
  return (
    <header className="absolute inset-x-0 top-0 z-30 print:hidden">
      <div className="mx-auto flex max-w-2xl items-center gap-2 px-4 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <button type="button" onClick={onMenu} aria-expanded={menuOpen} aria-label={t('Open the menu')} className={roundButton}>
          <Icon name="menu" />
        </button>
        <div className="flex min-w-0 flex-1 items-center justify-center gap-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/nova-mark.svg" alt="" width={36} height={36} className="client-logo h-9 w-9 shrink-0" />
          <span className="text-lg font-bold tracking-[0.18em] text-white">NOVA</span>
        </div>
        <Link
          href="/app/notifications"
          aria-label={unreadNotifications > 0 ? t('Notifications, {0} new', unreadNotifications) : t('Notifications')}
          className={roundButton}
        >
          <Icon name="bell" />
          {unreadNotifications > 0 ? (
            <span
              aria-hidden="true"
              className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--brand-strong)] px-1 text-[11px] font-bold text-white ring-2 ring-[var(--hero-base)]"
            >
              {unreadNotifications > 99 ? '99+' : unreadNotifications}
            </span>
          ) : null}
        </Link>
        <button
          type="button"
          data-view-ok
          onClick={() => onTheme(next)}
          aria-label={t('Theme: {0}. Switch to {1}', t(THEME_LABEL[theme]), t(THEME_LABEL[next]))}
          title={t('Theme: {0}', t(THEME_LABEL[theme]))}
          className={roundButton}
        >
          <Icon name={THEME_ICON[theme]} />
        </button>
      </div>
    </header>
  );
}
