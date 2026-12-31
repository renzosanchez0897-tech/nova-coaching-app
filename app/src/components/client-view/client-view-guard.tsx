'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { clientViewHref } from '@/lib/client-view/paths';
import { CLIENT_VIEW_MESSAGE, type ClientViewNews } from './messages';
import { useT } from '#language';

const READ_ONLY = 'Read only: nothing is saved in Client view.';
const NOT_SHOWN = 'This page is not shown in Client view.';
const NOTICE_MS = 2600;

// Buttons that only open, close or turn a page. Every other button is taken for one that saves, and does nothing here.
const HARMLESS = '[data-view-ok], [aria-expanded]';
// Text boxes can be tapped, but typing is refused below.
const TYPED = 'textarea, input:not([type]), input[type="text"], input[type="number"], input[type="search"], input[type="email"], input[type="tel"], input[type="password"]';

// Keeps the phone in Client view on the client being viewed, and read only. The proxy refuses every save as well; this
// stops the tap first, so the coach sees a short note instead of an error.
export function ClientViewGuard({ clientId, welcomeWaiting }: { clientId: string; welcomeWaiting: boolean }) {
  const t = useT();
  const router = useRouter();
  const [notice, setNotice] = useState<string | null>(null);
  const noticeRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    let timer = 0;
    const tell = (text: string) => {
      setNotice(text);
      // The top layer, so the note also shows over an open sheet.
      const element = noticeRef.current;
      if (element?.matches(':popover-open')) element.hidePopover();
      element?.showPopover();
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (element?.matches(':popover-open')) element.hidePopover();
        setNotice(null);
      }, NOTICE_MS);
    };
    const refuse = (event: Event, text = READ_ONLY) => {
      event.preventDefault();
      event.stopPropagation();
      tell(text);
    };

    const onClick = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      const link = target?.closest('a[href]');
      if (link instanceof HTMLAnchorElement) {
        // A video on another site opens in its own tab, as it does for the client.
        if (link.origin !== window.location.origin) return;
        // Only the move itself is stopped, so the link's own click still closes the menu it is in.
        event.preventDefault();
        const to = clientViewHref(clientId, `${link.pathname}${link.search}${link.hash}`);
        if (to) router.push(to);
        else tell(NOT_SHOWN);
        return;
      }
      const control = target?.closest('button, input, select, textarea');
      if (!control || control.matches(HARMLESS) || control.matches(TYPED)) return;
      refuse(event);
    };
    // A list, a slider or a tick box changes before the click, so it is stopped on the way down.
    const onPress = (event: Event) => {
      const control = event.target instanceof Element ? event.target.closest('select, input') : null;
      if (control && !control.matches(TYPED)) refuse(event);
    };
    const onType = (event: Event) => refuse(event);

    window.addEventListener('click', onClick, true);
    window.addEventListener('mousedown', onPress, true);
    window.addEventListener('beforeinput', onType, true);
    window.addEventListener('submit', onType, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('click', onClick, true);
      window.removeEventListener('mousedown', onPress, true);
      window.removeEventListener('beforeinput', onType, true);
      window.removeEventListener('submit', onType, true);
    };
  }, [clientId, router]);

  // Tells the panel around the phone when the client has not answered the welcome questions yet.
  useEffect(() => {
    if (window.parent === window) return;
    const news: ClientViewNews = { type: CLIENT_VIEW_MESSAGE, clientId, welcomeWaiting };
    window.parent.postMessage(news, window.location.origin);
  }, [clientId, welcomeWaiting]);

  return (
    <p
      ref={noticeRef}
      popover="manual"
      role="status"
      className="fixed inset-x-6 bottom-28 top-auto m-0 mx-auto w-auto max-w-sm rounded-2xl border-0 bg-[#0f424b] px-4 py-3 text-center text-sm font-semibold text-white shadow-[0_10px_30px_rgba(0,0,0,0.35)]"
    >
      {t.maybe(notice)}
    </p>
  );
}
