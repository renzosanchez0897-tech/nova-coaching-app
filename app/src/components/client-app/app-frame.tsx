'use client';

import { usePathname } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { useClientView } from '@/components/client-view/client-view-context';
import { appPathname } from '@/lib/client-view/paths';
import { MenuSheet } from './menu-sheet';
import { TabBar } from './tab-bar';
import { THEME_COOKIE, type ClientTheme } from './theme';
import { TopBar } from './top-bar';
import { WorkoutPill } from './workout-pill';
import { useT } from '#language';

// Pages that print the disclaimer line themselves (Home has its own card), so the frame does not print it twice.
const OWN_DISCLAIMER = ['/app/home', '/app/labs', '/app/progress', '/app/today', '/app/workouts', '/app/diet', '/app/daily-log', '/app/checkin'];

// The workout logger is full screen: no top bar and no tab bar.
const LOGGER = /^\/app\/workouts\/[^/]+\/log$/;

// The client app's frame: the top bar over the hero, the page, the floating tab bar, and the running workout's pill.
// The theme is kept in a cookie for a year, so the next visit opens in the same theme.
export function AppFrame({
  initialTheme,
  unreadNotifications,
  unreadMessages,
  children,
}: {
  initialTheme: ClientTheme;
  unreadNotifications: number;
  unreadMessages: number;
  children: ReactNode;
}) {
  const t = useT();
  const pathname = appPathname(usePathname());
  const viewing = useClientView() !== null;
  const [theme, setTheme] = useState<ClientTheme>(initialTheme);
  const [menuOpen, setMenuOpen] = useState(false);
  const logger = LOGGER.test(pathname);

  function chooseTheme(next: ClientTheme) {
    setTheme(next);
    // In Client view the choice is not kept: it is the coach's browser, not the client's.
    if (viewing) return;
    document.cookie = `${THEME_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
  }

  return (
    <div className="client-app relative min-h-dvh" data-theme={theme}>
      {logger ? null : (
        <TopBar
          unreadNotifications={unreadNotifications}
          theme={theme}
          onTheme={chooseTheme}
          onMenu={() => setMenuOpen(true)}
          menuOpen={menuOpen}
        />
      )}
      <main className={`client-main mx-auto w-full max-w-2xl space-y-6 px-4 ${logger ? 'pb-4' : 'pb-36'}`}>
        {children}
        {OWN_DISCLAIMER.some((path) => pathname.startsWith(path)) ? null : (
          <p className="pt-2 text-center text-xs text-[var(--ink-3)]">{t('Educational wellness tool, not medical advice.')}</p>
        )}
      </main>
      {logger ? null : <TabBar unreadMessages={unreadMessages} />}
      <WorkoutPill hidden={logger} />
      <MenuSheet open={menuOpen} onClose={() => setMenuOpen(false)} />
    </div>
  );
}
