import type { Viewport } from 'next';
import { Suspense } from 'react';
import { CoachShell } from '@/components/coach-shell/coach-shell';
import { CoachChatHost } from '@/components/chat/coach-chat-host';
import { RecorderProvider } from '@/components/recorder/recorder-provider';
import { COACH_NAV } from '@/lib/nav';
import { PortugueseCoach } from '@/lib/language/portuguese-coach';
import { getLanguage } from '@/lib/language/server';
import { requireCoach, signedInFirstName } from '@/lib/session';
import './coach-theme.css';

// The browser bar on a phone takes the page's colour (--color-canvas in coach-theme.css).
export const viewport: Viewport = { themeColor: '#f1f6f4' };

// Every coach page sits inside the shell. The navigation comes from one config, the same one the search reads.
// The greeting under "Coaching" uses the coach's first name. The side chat is rendered here, so a Message button on any
// coach page can open it. The screen recorder (Record, under Tools) wraps the shell, so a recording keeps going while the
// coach moves between coach pages.
export default async function CoachLayout({ children }: { children: React.ReactNode }) {
  await requireCoach();
  const greeting = await signedInFirstName();
  const shell = (
    <RecorderProvider>
      <CoachShell groups={COACH_NAV} greeting={greeting}>
        {children}
        <Suspense fallback={null}>
          <CoachChatHost />
        </Suspense>
      </CoachShell>
    </RecorderProvider>
  );
  return (await getLanguage()) === 'pt' ? <PortugueseCoach>{shell}</PortugueseCoach> : shell;
}
