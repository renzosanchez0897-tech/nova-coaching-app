'use client';

import { useEffect, useRef, useState, useSyncExternalStore, type PointerEvent } from 'react';
import { useAppRouter } from '@/components/client-view/client-view-context';
import { elapsedSeconds, formatClock, restLeft, toggleClock, toggleRest } from '@/lib/workout-session';
import { Icon } from './icons';
import { activeSnapshot, loggerHref, subscribeActive, writeActive } from './workout-store';
import { useT } from '#language';

// Bottom offset (px) when docked above the tab bar, and the highest the pill may be dragged: never into the top 40% of
// the screen, where the top bar and page titles are (section 15, fix 2).
const DOCK = 104;
const TOP_LIMIT = 0.4;

// The running workout, floating over the app after the client leaves the logger: "⠿ REST 0:40 ❚❚ ×", or the workout
// clock when no rest is running. Tapping it reopens the logger; it can be dragged up and down by its handle.
export function WorkoutPill({ hidden }: { hidden: boolean }) {
  const t = useT();
  const router = useAppRouter();
  const active = useSyncExternalStore(subscribeActive, activeSnapshot, () => null);
  const [now, setNow] = useState(() => Date.now());
  const [bottom, setBottom] = useState(DOCK);
  const drag = useRef<{ startY: number; startBottom: number } | null>(null);
  const show = active !== null && !hidden;

  useEffect(() => {
    if (!show) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [show]);

  if (!show || !active) return null;

  const resting = active.rest !== null && restLeft(active.rest, now) > 0;
  const label = resting && active.rest ? t('Rest {0}', formatClock(restLeft(active.rest, now))) : formatClock(elapsedSeconds(active.clock, now));
  const paused = resting ? active.rest?.pausedLeft !== null : active.clock.pausedAt !== null;

  function clamp(value: number): number {
    const max = window.innerHeight * (1 - TOP_LIMIT) - 56;
    return Math.min(Math.max(value, DOCK), Math.max(DOCK, max));
  }
  function onPointerDown(event: PointerEvent<HTMLSpanElement>) {
    drag.current = { startY: event.clientY, startBottom: bottom };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function onPointerMove(event: PointerEvent<HTMLSpanElement>) {
    if (!drag.current) return;
    setBottom(clamp(drag.current.startBottom + (drag.current.startY - event.clientY)));
  }
  function onPointerUp() {
    drag.current = null;
  }

  const button = 'flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/15 hover:bg-white/25 focus-visible:outline-2 focus-visible:outline-white';

  return (
    <div
      className="fixed right-3 z-40 flex items-center gap-1 rounded-full bg-primary py-1 pl-1 pr-1.5 text-white shadow-[0_10px_30px_rgba(0,0,0,0.35)] print:hidden"
      style={{ bottom: `calc(${bottom}px + env(safe-area-inset-bottom))` }}
      role="region"
      aria-label={t('Workout running: {0}', active.name)}
    >
      <span
        aria-hidden="true"
        className="flex h-9 w-6 cursor-grab touch-none items-center justify-center text-lg leading-none text-white/70"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        ⠿
      </span>
      <button
        type="button"
        onClick={() => router.push(loggerHref(active))}
        className="flex min-h-9 items-center gap-2 rounded-full px-2 text-sm font-bold tabular-nums focus-visible:outline-2 focus-visible:outline-white"
        aria-label={t('Back to {0}, {1}', active.name, label)}
      >
        <Icon name="dumbbell" size={16} />
        <span className={resting ? 'uppercase tracking-wider' : ''}>{label}</span>
      </button>
      <button
        type="button"
        onClick={() => {
          const at = Date.now();
          const current = activeSnapshot();
          if (!current) return;
          if (resting && current.rest) writeActive({ ...current, rest: toggleRest(current.rest, at) });
          else writeActive({ ...current, clock: toggleClock(current.clock, at) });
        }}
        aria-label={paused ? t('Resume') : t('Pause')}
        className={button}
      >
        <span className="text-xs">{paused ? '▶' : '❚❚'}</span>
      </button>
      <button type="button" onClick={() => writeActive(null)} aria-label={t('End this workout session. Your logged sets stay saved.')} className={button}>
        <Icon name="close" size={16} />
      </button>
    </div>
  );
}
