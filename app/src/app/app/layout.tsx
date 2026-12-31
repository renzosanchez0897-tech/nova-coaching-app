import type { Viewport } from 'next';
import { cookies } from 'next/headers';
import type { ReactNode } from 'react';
import { AppFrame } from '@/components/client-app/app-frame';
import { THEME_COOKIE, parseTheme, themeColor } from '@/components/client-app/theme';
import { ClientViewProvider } from '@/components/client-view/client-view-context';
import { ClientViewGuard } from '@/components/client-view/client-view-guard';
import { ServiceWorkerRegister } from '@/components/service-worker-register';
import { loadPendingIntake } from '@/lib/client-intake';
import { requireClient } from '@/lib/session';
import { IntakeGate } from './intake-gate';
import { ClientMessagePopup } from '@/components/client-message-popup';
import { NotificationRefresh } from '@/components/notification-refresh';
import { notificationSignature } from '@/lib/notification-pulse';
import { createClient } from '@/lib/supabase/server';
import './client-theme.css';

export async function generateViewport(): Promise<Viewport> {
  return { themeColor: themeColor(await savedTheme()) };
}

async function savedTheme() {
  return parseTheme((await cookies()).get(THEME_COOKIE)?.value);
}

export default async function ClientLayout({ children }: { children: ReactNode }) {
  const viewer = await requireClient();
  const supabase = await createClient();
  // A coach looking at this client's app: the same frame in the default look, with nothing that marks messages as read,
  // asks questions or installs the app.
  if (viewer.clientView) {
    const { data, error } = await supabase.from('form_submissions').select('id, forms!inner(system_key)').eq('forms.system_key', 'client_intake').limit(1);
    if (error) throw error;
    return (
      <ClientViewProvider clientId={viewer.clientId}>
        <AppFrame initialTheme="light" unreadNotifications={0} unreadMessages={0}>
          {children}
        </AppFrame>
        <ClientViewGuard clientId={viewer.clientId} welcomeWaiting={data.length === 0} />
      </ClientViewProvider>
    );
  }
  // Until the welcome questions are sent, the client sees only those.
  const intake = await loadPendingIntake(supabase);
  if (intake) {
    return (
      <div className="client-app min-h-dvh" data-theme={await savedTheme()}>
        <IntakeGate form={intake} />
        <ServiceWorkerRegister />
      </div>
    );
  }
  const [unreadResult, messagesResult, noteResult, theme] = await Promise.all([
    // The count on the bell: unread notifications that have not been dismissed.
    supabase.from('notifications').select('id', { count: 'exact', head: true }).is('read_at', null).is('dismissed_at', null),
    // How many messages from the coach the client has not read yet, for the count on Messages.
    supabase
      .from('notifications')
      .select('id', { count: 'exact', head: true })
      .eq('kind', 'coach_message')
      .is('read_at', null)
      .is('dismissed_at', null),
    // The newest message from the coach that the client has not opened or closed yet.
    supabase
      .from('notifications')
      .select('id, title, body')
      .eq('kind', 'coach_message')
      .is('read_at', null)
      .is('dismissed_at', null)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    savedTheme(),
  ]);
  for (const result of [unreadResult, messagesResult, noteResult]) {
    if (result.error) throw result.error;
  }
  const coachNote = noteResult.data as { id: string; title: string; body: string | null } | null;

  return (
    <>
      <AppFrame
        initialTheme={theme}
        unreadNotifications={unreadResult.count ?? 0}
        unreadMessages={messagesResult.count ?? 0}
      >
        {children}
        {coachNote ? <ClientMessagePopup note={coachNote} /> : null}
        <NotificationRefresh signature={notificationSignature(unreadResult.count ?? 0, messagesResult.count ?? 0, coachNote?.id ?? null)} />
      </AppFrame>
      <ServiceWorkerRegister />
    </>
  );
}
