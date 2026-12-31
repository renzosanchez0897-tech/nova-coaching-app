'use client';

import { useState } from 'react';
import { getFormMediaViewUrl } from '@/app/_actions/form-media';
import { linkClass } from '@/components/styles';
import { useT } from '#language';

// Two check-ins' photos side by side, matched by spot (Front with Front, Side with Side). The pictures are asked for when
// the coach opens the comparison, since their links last only a few minutes. Videos are not compared.
type Item = { path: string; slot: string; kind: 'photo' | 'video' };

type ViewResult = { ok: true; url: string } | { ok: false; message: string };

// The coach's own link is the default. The client's progress screen passes its own, which only reaches the client's files.
export function MediaCompare({
  current,
  previous,
  currentLabel,
  previousLabel,
  loadUrl = getFormMediaViewUrl,
}: {
  current: Item[];
  previous: Item[];
  currentLabel: string;
  previousLabel: string;
  loadUrl?: (input: { path: string }) => Promise<ViewResult>;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const currentPhotos = current.filter((item) => item.kind === 'photo');
  const previousPhotos = previous.filter((item) => item.kind === 'photo');
  if (currentPhotos.length === 0 || previousPhotos.length === 0) return null;

  const spots = Array.from(new Set([...previousPhotos, ...currentPhotos].map((item) => item.slot)));

  async function openComparison() {
    setOpen(true);
    setMessage(null);
    const wanted = [...previousPhotos, ...currentPhotos].filter((item) => !urls[item.path]);
    if (wanted.length === 0) return;
    setLoading(true);
    const results = await Promise.all(wanted.map((item) => loadUrl({ path: item.path })));
    setLoading(false);
    const next: Record<string, string> = {};
    results.forEach((result, index) => {
      if (result.ok) next[wanted[index].path] = result.url;
      else setMessage(result.message);
    });
    setUrls((existing) => ({ ...existing, ...next }));
  }

  if (!open) {
    return (
      <button type="button" onClick={openComparison} className={`${linkClass} min-h-11 text-sm`}>
        {t('Compare with {0}', t(previousLabel).toLowerCase())}
      </button>
    );
  }

  return (
    <div className="space-y-3 rounded-lg border border-neutral-200 bg-white p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium text-neutral-900">{t('Photos side by side')}</p>
        <button type="button" onClick={() => setOpen(false)} className={`${linkClass} min-h-11 text-sm`}>
          {t('Close comparison')}
        </button>
      </div>
      {loading ? <p className="text-sm text-neutral-700">{t('Loading the photos...')}</p> : null}
      {spots.map((spot) => {
        const before = previousPhotos.find((item) => item.slot === spot);
        const after = currentPhotos.find((item) => item.slot === spot);
        return (
          <div key={spot || 'photo'} className="space-y-1">
            {spot ? <p className="text-sm font-medium text-neutral-800">{t(spot)}</p> : null}
            <div className="grid grid-cols-2 gap-2">
              <figure className="space-y-1">
                <figcaption className="text-xs text-neutral-700">{t(previousLabel)}</figcaption>
                {before && urls[before.path] ? (
                  // A signed link to one photo, so a plain img is used.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={urls[before.path]} alt={`${previousLabel}${spot ? `, ${spot}` : ''}`} className="aspect-[3/4] w-full rounded-md object-cover" />
                ) : (
                  <p className="flex aspect-[3/4] items-center justify-center rounded-md bg-neutral-100 text-xs text-neutral-700">{t('No photo')}</p>
                )}
              </figure>
              <figure className="space-y-1">
                <figcaption className="text-xs text-neutral-700">{t(currentLabel)}</figcaption>
                {after && urls[after.path] ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={urls[after.path]} alt={`${currentLabel}${spot ? `, ${spot}` : ''}`} className="aspect-[3/4] w-full rounded-md object-cover" />
                ) : (
                  <p className="flex aspect-[3/4] items-center justify-center rounded-md bg-neutral-100 text-xs text-neutral-700">{t('No photo')}</p>
                )}
              </figure>
            </div>
          </div>
        );
      })}
      {message ? (
        <p role="alert" className="text-sm text-red-700">
          {t(message)}
        </p>
      ) : null}
    </div>
  );
}
