'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { buttonBase, buttonVariants, monoLabel } from '@/components/ui/classes';
import { clientViewHref, clientViewStart } from '@/lib/client-view/paths';
import { localIsoDate } from '@/lib/dates';
import { isClientViewNews } from './messages';
import { useT } from '#language';

// The size of the phone's screen, and the frame around it.
const SCREEN = { width: 390, height: 844 };
const BEZEL = 10;

function EyeIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

// The Client view button on a client's pages: it opens this client's app in a phone at the side, read only, on the page
// that matches the tab the coach is on. The phone shows the client's real pages (see lib/client-view).
export function ClientViewButton({ clientId, clientName, joined }: { clientId: string; clientName: string; joined: boolean }) {
  const t = useT();
  const pathname = usePathname();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [src, setSrc] = useState<string | null>(null);

  function open() {
    setSrc(clientViewHref(clientId, `${clientViewStart(pathname)}?date=${localIsoDate()}`));
    dialogRef.current?.showModal();
  }

  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={open} className={`${buttonBase} ${buttonVariants.secondary}`}>
        <EyeIcon />
        {t('Client view')}
      </button>
      <dialog
        ref={dialogRef}
        aria-labelledby="client-view-title"
        onClose={() => setSrc(null)}
        onClick={(event) => {
          // A click on the dialog itself (not its content) is a click on the backdrop.
          if (event.target === dialogRef.current) dialogRef.current?.close();
        }}
        className="m-0 ml-auto h-dvh max-h-none outline-none w-[min(100vw,29rem)] max-w-none border-l border-line bg-canvas p-0 text-ink backdrop:bg-[#0c2a30]/45 print:hidden"
      >
        {src ? <Panel key={src} src={src} clientId={clientId} clientName={clientName} joined={joined} onClose={() => dialogRef.current?.close()} /> : null}
      </dialog>
    </>
  );
}

function Panel({ src, clientId, clientName, joined, onClose }: { src: string; clientId: string; clientName: string; joined: boolean; onClose: () => void }) {
  const t = useT();
  const space = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [welcomeWaiting, setWelcomeWaiting] = useState(false);
  const firstName = clientName.trim().split(/\s+/)[0] || clientName;
  const outer = { width: SCREEN.width + BEZEL * 2, height: SCREEN.height + BEZEL * 2 };

  // The whole phone always fits: it shrinks with the window and is never drawn larger than life.
  useEffect(() => {
    const element = space.current;
    if (!element) return;
    const fit = () => setScale(Math.min(1, element.clientWidth / outer.width, element.clientHeight / outer.height));
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    return () => observer.disconnect();
  }, [outer.width, outer.height]);

  useEffect(() => {
    const onNews = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || !isClientViewNews(event.data) || event.data.clientId !== clientId) return;
      setWelcomeWaiting(event.data.welcomeWaiting);
    };
    window.addEventListener('message', onNews);
    return () => window.removeEventListener('message', onNews);
  }, [clientId]);

  const note = !joined
    ? t('{0} has not joined yet. This is what they will see once they join.', firstName)
    : welcomeWaiting
      ? t('{0} still has to answer the welcome questions. Until then their app shows only those.', firstName)
      : null;

  return (
    <div className="flex h-full flex-col gap-4 p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className={monoLabel}>{t('Client view')}</p>
          <h2 id="client-view-title" className="truncate text-xl font-semibold text-ink">
            {t("{0}'s app", firstName)}
          </h2>
        </div>
        <button type="button" onClick={onClose} aria-label={t('Close Client view')} className={`${buttonBase} ${buttonVariants.secondary} w-11 !px-0 text-lg`}>
          ×
        </button>
      </div>
      {note ? <p className="rounded-[var(--radius-control)] border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-warn">{t(note)}</p> : null}
      <div ref={space} className="relative min-h-0 flex-1">
        <div className="absolute left-1/2 top-0 -translate-x-1/2" style={{ width: outer.width * scale, height: outer.height * scale }}>
          <div
            className="relative origin-top-left overflow-hidden rounded-[54px] bg-[#0b1f24] shadow-[0_24px_60px_rgba(12,42,48,0.35)]"
            style={{ width: outer.width, height: outer.height, padding: BEZEL, transform: `scale(${scale})` }}
          >
            {/* No forms and no moving the page around it: the phone can only show. Videos on other sites open in a new tab. */}
            <iframe
              src={src}
              title={t("{0}'s app, read only", clientName)}
              sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
              allow="fullscreen; autoplay"
              onLoad={() => setLoaded(true)}
              className="block rounded-[44px] border-0 bg-white"
              style={{ width: SCREEN.width, height: SCREEN.height }}
            />
            {loaded ? null : (
              <p role="status" className="absolute inset-0 flex items-center justify-center text-lg text-muted">
                {t("Opening {0}'s app…", firstName)}
              </p>
            )}
          </div>
        </div>
      </div>
      <p className="text-sm text-muted">{t('Read only: nothing you tap here is saved or sent. Photos, settings and privacy choices are not shown.')}</p>
    </div>
  );
}
