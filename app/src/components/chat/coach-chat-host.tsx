'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { openCoachChat } from '@/app/_actions/coach-chat';
import { chatCloseHref, CHAT_PARAM } from '@/lib/chat-href';
import type { CoachThread } from '@/lib/coach-thread';
import { ChatDock } from './chat-dock';

// The side chat for the client named in the address (?chat=<id>). The coach layout renders it once, so every coach page can
// open it: the Message buttons on the dashboard, on the overview and on every client tab all set that address. The thread
// loads when the panel opens, and loads again after a message is sent, edited or deleted.
export function CoachChatHost() {
  const pathname = usePathname();
  const search = useSearchParams();
  const clientId = search.get(CHAT_PARAM);
  const [loaded, setLoaded] = useState<{ clientId: string; thread: CoachThread } | null>(null);
  const [version, setVersion] = useState(0);
  const changed = useCallback(() => setVersion((value) => value + 1), []);

  useEffect(() => {
    if (!clientId) return;
    let live = true;
    openCoachChat(clientId).then((result) => {
      if (live && result.ok) setLoaded({ clientId, thread: result.thread });
    });
    return () => {
      live = false;
    };
  }, [clientId, version]);

  // A thread for another client is never shown, so switching clients cannot show the wrong conversation.
  if (!clientId || !loaded || loaded.clientId !== clientId) return null;
  return (
    <ChatDock
      clientId={loaded.thread.clientId}
      clientName={loaded.thread.clientName}
      joined={loaded.thread.joined}
      items={loaded.thread.items}
      closeHref={chatCloseHref(pathname, search.toString())}
      onChanged={changed}
    />
  );
}
