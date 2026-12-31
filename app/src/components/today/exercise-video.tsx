'use client';

import { useRef, useState } from 'react';
import { linkClass } from '@/components/styles';
import { isSecureLink, videoKind } from '@/lib/exercise-video';
import { useT } from '#language';

const focusClass = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary';

// The clip that shows how an exercise is done. Tapping it opens the video in a pop-up inside the app, with a close button.
// Other secure links (not a video file) open in a new tab. The "row" look is a small frame with words beside it, for a
// workout. The "frame" look is the square frame alone, for the exercise gallery.
export function ExerciseVideo({
  src,
  thumbnail,
  name,
  look = 'row',
}: {
  src: string | null;
  thumbnail: string | null;
  name: string;
  look?: 'row' | 'frame';
}) {
  const t = useT();
  const dialogRef = useRef<HTMLDialogElement>(null);
  // The video is only on the page while the pop-up is open, so a closed one never loads or plays.
  const [open, setOpen] = useState(false);
  const kind = videoKind(src);
  if (!isSecureLink(src) || kind === null) return null;

  const isFrame = look === 'frame';
  const poster = isSecureLink(thumbnail) ? thumbnail : undefined;
  const label = t('Watch how to do {0}', name);

  const picture = (
    <>
      {poster ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={poster} alt="" className="h-full w-full object-cover" />
      ) : kind === 'file' ? (
        // No picture is saved for this clip, so its own first moment stands in for one.
        <video
          src={`${src}#t=0.1`}
          muted
          playsInline
          preload="metadata"
          tabIndex={-1}
          aria-hidden="true"
          className="pointer-events-none h-full w-full object-cover"
        />
      ) : null}
      <span aria-hidden="true" className="absolute inset-0 flex items-center justify-center bg-black/25 text-white">
        ▶
      </span>
    </>
  );

  if (kind === 'link') {
    return isFrame ? (
      <a
        href={src}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={t('{0} (opens in a new tab)', label)}
        className={`relative block h-12 w-12 shrink-0 overflow-hidden rounded-md bg-[#0f424b] ${focusClass}`}
      >
        {picture}
      </a>
    ) : (
      <a href={src} target="_blank" rel="noopener noreferrer" className={`${linkClass} text-sm`}>
        {t('{0} (opens in a new tab)', label)}
      </a>
    );
  }

  function show() {
    setOpen(true);
    dialogRef.current?.showModal();
  }

  return (
    <>
      {isFrame ? (
        <button
          type="button"
          aria-label={label}
          data-view-ok
          onClick={show}
          className={`relative h-12 w-12 shrink-0 cursor-pointer overflow-hidden rounded-md bg-[#0f424b] ${focusClass}`}
        >
          {picture}
        </button>
      ) : (
        <button type="button" data-view-ok onClick={show} className="flex items-center gap-3 text-left text-sm">
          <span className="relative h-16 w-12 shrink-0 overflow-hidden rounded-md bg-[#0f424b]">{picture}</span>
          <span className={linkClass}>{label}</span>
        </button>
      )}
      <dialog
        ref={dialogRef}
        aria-label={t('How to do {0}', name)}
        onClose={() => setOpen(false)}
        className="m-auto w-[min(100%-2rem,30rem)] rounded-lg bg-white p-3 backdrop:bg-black/60"
      >
        <div className="mb-2 flex items-center justify-between gap-3">
          <p className="font-medium text-neutral-900">{name}</p>
          <button
            type="button"
            data-view-ok
            onClick={() => dialogRef.current?.close()}
            className="rounded-md border border-neutral-300 px-3 py-1 text-sm text-neutral-900"
          >
            {t('Close')}
          </button>
        </div>
        {open ? (
          <video
            src={src}
            poster={poster}
            controls
            autoPlay
            playsInline
            preload="metadata"
            className="max-h-[75dvh] w-full rounded-md bg-black"
          >
            <a href={src} className={linkClass}>
              {label}
            </a>
          </video>
        ) : null}
      </dialog>
    </>
  );
}
