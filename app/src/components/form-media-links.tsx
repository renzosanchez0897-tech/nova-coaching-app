'use client';

import { useState } from 'react';
import { getFormMediaViewUrl } from '@/app/_actions/form-media';
import { linkClass } from '@/components/styles';
import { useT } from '#language';

// The photos and videos a client sent with a form. Tapping one shows it right here: a photo as a picture, a video with
// its own player. Each link to the file lasts a few minutes, so it is asked for when it is tapped.
type Shown = { path: string; url: string; kind: 'photo' | 'video'; label: string };

export function FormMediaLinks({ media }: { media: { path: string; slot: string; kind: 'photo' | 'video' }[] }) {
  const t = useT();
  const [shown, setShown] = useState<Shown | null>(null);
  const [busyPath, setBusyPath] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  if (media.length === 0) return null;

  async function show(item: { path: string; slot: string; kind: 'photo' | 'video' }, label: string) {
    setMessage(null);
    setBusyPath(item.path);
    const result = await getFormMediaViewUrl({ path: item.path });
    setBusyPath(null);
    if (!result.ok) {
      setMessage(result.message);
      return;
    }
    setShown({ path: item.path, url: result.url, kind: item.kind, label });
  }

  return (
    <div className="space-y-2">
      <p className="text-sm text-neutral-800">{t('Photos and videos')}</p>
      <ul className="flex flex-wrap gap-3">
        {media.map((item, index) => {
          const noun = item.kind === 'video' ? 'video' : 'photo';
          const verb = item.kind === 'video' ? 'Watch' : 'View';
          const label = item.slot ? `${item.slot} ${noun}` : `${noun} ${index + 1}`;
          return (
            <li key={item.path}>
              <button
                type="button"
                aria-pressed={shown?.path === item.path}
                disabled={busyPath !== null}
                onClick={() => show(item, label)}
                className={`${linkClass} min-h-11 text-sm disabled:opacity-60`}
              >
                {busyPath === item.path ? t('Loading...') : `${t(verb)} ${label}`}
              </button>
            </li>
          );
        })}
      </ul>

      {shown ? (
        <div className="space-y-2 rounded-lg border border-neutral-200 bg-white p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-medium text-neutral-900">{t(shown.label)}</p>
            <button type="button" onClick={() => setShown(null)} className={`${linkClass} min-h-11 text-sm`}>
              {t('Close')}
            </button>
          </div>
          {shown.kind === 'video' ? (
            <video key={shown.path} src={shown.url} controls playsInline preload="metadata" className="max-h-96 w-full rounded-md bg-black" />
          ) : (
            // A signed link to one photo: plain img, since its address is only valid for a few minutes.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={shown.url} alt={t(shown.label)} className="max-h-96 w-full rounded-md object-contain" />
          )}
        </div>
      ) : null}

      {message ? (
        <p role="alert" className="text-sm text-red-700">
          {t(message)}
        </p>
      ) : null}
    </div>
  );
}
