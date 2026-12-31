'use client';

import type { SyntheticEvent } from 'react';

// A screen recording as a player. A WebM file straight from the browser's recorder does not say how long it is, so its
// time bar cannot be dragged: the player jumps to the end once to read the length, then back to the start.
function findLength(event: SyntheticEvent<HTMLVideoElement>) {
  const video = event.currentTarget;
  if (video.duration !== Infinity) return;
  const back = () => {
    video.removeEventListener('timeupdate', back);
    video.currentTime = 0;
  };
  video.addEventListener('timeupdate', back);
  video.currentTime = Number.MAX_SAFE_INTEGER;
}

export function RecordedVideo({ src, label, className = '' }: { src: string; label: string; className?: string }) {
  return (
    <video
      src={src}
      controls
      playsInline
      preload="metadata"
      aria-label={label}
      onLoadedMetadata={findLength}
      className={`block w-full rounded-lg bg-black ${className}`}
    />
  );
}
