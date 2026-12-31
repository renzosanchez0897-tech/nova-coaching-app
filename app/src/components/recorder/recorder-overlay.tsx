'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Button } from '@/components/ui/button';
import { focusRing } from '@/components/ui/classes';
import { CAMERA_SIZES, MESSAGE_VIDEO_MAX_SECONDS, formatClock } from '@/lib/message-video';
import { RECORD_PAGE, useRecorder } from './recorder-provider';
import { useT } from '#language';

// On top of every coach page while the recorder runs: the camera in a round bubble, in the size chosen on the Record page,
// with the clock and the Stop button above it. The bubble starts at the bottom right and can be dragged anywhere. A tab or
// screen recording takes it in, because it is part of the page.

const EDGE = 16;

function clamp(value: number, low: number, high: number): number {
  return Math.min(Math.max(value, low), Math.max(low, high));
}

export function RecorderOverlay() {
  const t = useT();
  const pathname = usePathname();
  const { status, cameraStream, cameraSize, elapsed, stop, recording } = useRecorder();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  // Distance of the bubble from the right and bottom edges of the window.
  const [place, setPlace] = useState({ right: 24, bottom: 24 });
  const size = CAMERA_SIZES[cameraSize];

  useEffect(() => {
    if (videoRef.current) videoRef.current.srcObject = cameraStream;
  }, [cameraStream]);

  function drag(event: ReactPointerEvent<HTMLVideoElement>) {
    const target = event.currentTarget;
    const from = { x: event.clientX, y: event.clientY, ...place };
    target.setPointerCapture(event.pointerId);
    const move = (next: PointerEvent) => {
      setPlace({
        right: clamp(from.right - (next.clientX - from.x), EDGE, window.innerWidth - size - EDGE),
        bottom: clamp(from.bottom - (next.clientY - from.y), EDGE, window.innerHeight - size - EDGE),
      });
    };
    const end = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', end);
      target.removeEventListener('pointercancel', end);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', end);
    target.addEventListener('pointercancel', end);
  }

  // A finished recording waits on the Record page. Elsewhere a small note says so, so it is not forgotten.
  if (status === 'ready' && recording && pathname !== RECORD_PAGE) {
    return (
      <div className="fixed bottom-4 right-4 z-[60] print:hidden">
        <Link
          href={RECORD_PAGE}
          className={`inline-flex min-h-11 items-center gap-2 rounded-full border border-line bg-surface px-4 text-sm font-semibold text-ink shadow-lg hover:bg-canvas ${focusRing}`}
        >
          <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-accent" />
          {t('Your recording is ready to send')}
        </Link>
      </div>
    );
  }

  if (!cameraStream) return null;
  const right = typeof window === 'undefined' ? place.right : clamp(place.right, EDGE, window.innerWidth - size - EDGE);
  const bottom = typeof window === 'undefined' ? place.bottom : clamp(place.bottom, EDGE, window.innerHeight - size - EDGE);

  return (
    <div className="fixed z-[60] flex flex-col items-end gap-2 print:hidden" style={{ right, bottom }}>
      <div role="status" className="flex items-center gap-2 rounded-full border border-line bg-surface/95 py-1 pl-3 pr-1 text-sm text-ink shadow-lg backdrop-blur">
        {status === 'recording' ? (
          <>
            <span aria-hidden="true" className="h-2.5 w-2.5 animate-pulse rounded-full bg-bad" />
            <span className="font-mono tabular-nums">
              {formatClock(elapsed)} / {formatClock(MESSAGE_VIDEO_MAX_SECONDS)}
            </span>
            <Button variant="danger" className="min-h-9 rounded-full px-4" onClick={stop}>
              {t('Stop')}
            </Button>
          </>
        ) : (
          <span className="py-1.5 pr-2 text-muted">{t('Choose what to share…')}</span>
        )}
      </div>
      <video
        ref={videoRef}
        autoPlay
        muted
        playsInline
        aria-label={t('Your camera')}
        onPointerDown={drag}
        title={t('Drag to move')}
        className="cursor-grab touch-none select-none rounded-full bg-sidebar object-cover shadow-xl ring-4 ring-white/90 active:cursor-grabbing [transform:scaleX(-1)]"
        style={{ width: size, height: size }}
      />
    </div>
  );
}
