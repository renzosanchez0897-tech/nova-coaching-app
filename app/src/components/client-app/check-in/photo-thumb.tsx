'use client';

import { useEffect, useState } from 'react';
import { getOwnFormMediaViewUrl } from '@/app/_actions/form-media';
import { useClientView } from '@/components/client-view/client-view-context';
import { useT } from '#language';

// One of the client's own uploaded photos. A fresh upload shows its local preview; a saved one asks for a short-lived
// view link when it is first shown.
export function PhotoThumb({ path, preview, alt, className = '' }: { path: string; preview?: string; alt: string; className?: string }) {
  const t = useT();
  const viewing = useClientView() !== null;
  const [fetched, setFetched] = useState<{ path: string; url: string | null } | null>(null);

  useEffect(() => {
    if (preview || viewing) return;
    let live = true;
    getOwnFormMediaViewUrl({ path }).then((result) => {
      if (live) setFetched({ path, url: result.ok ? result.url : null });
    });
    return () => {
      live = false;
    };
  }, [path, preview, viewing]);

  const current = fetched?.path === path ? fetched : null;
  const url = preview ?? current?.url ?? null;
  if (viewing) {
    return (
      <span className={`flex h-full w-full items-center justify-center bg-[var(--track)] p-1 text-center text-[11px] font-semibold text-[var(--ink-2)] ${className}`}>
        {t('Photo')}
      </span>
    );
  }
  const failed = !preview && current !== null && current.url === null;

  if (url) {
    // A signed storage link: next/image would need the storage host in its config, and the link expires anyway.
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={url} alt={alt} className={`h-full w-full object-cover ${className}`} />;
  }
  return (
    <span role="img" aria-label={failed ? t('{0}, could not be shown', alt) : t('{0}, loading', alt)} className={`block h-full w-full bg-[var(--track)] ${failed ? "" : "animate-pulse"} ${className}`} />
  );
}
