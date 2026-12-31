'use client';

import { useRouter } from 'next/navigation';
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { clientViewHref } from '@/lib/client-view/paths';

// The id of the client a coach is viewing. Null for a client in their own app, and on every coach page.
const ClientViewContext = createContext<string | null>(null);

export function ClientViewProvider({ clientId, children }: { clientId: string; children: ReactNode }) {
  return <ClientViewContext.Provider value={clientId}>{children}</ClientViewContext.Provider>;
}

export function useClientView(): string | null {
  return useContext(ClientViewContext);
}

// The router for moves the client app makes itself (not links). In Client view they stay on the client being viewed, and
// a move to a page that is not shown there does nothing.
export function useAppRouter(): { push: (href: string) => void; replace: (href: string) => void; refresh: () => void } {
  const router = useRouter();
  const clientId = useClientView();
  return useMemo(() => {
    const go = (move: (href: string) => void) => (href: string) => {
      const to = clientId ? clientViewHref(clientId, href) : href;
      if (to) move(to);
    };
    return { push: go(router.push), replace: go(router.replace), refresh: () => router.refresh() };
  }, [router, clientId]);
}
