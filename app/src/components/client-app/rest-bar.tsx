'use client';

import { formatClock } from '@/lib/workout-session';
import { Icon } from './icons';
import { useT } from '#language';

// The rest countdown, docked above the logger's footer in the primary colour: REST, a mute bell, the time left, and
// pause, +15s and Skip. At 0 it slides away.
export function RestBar({
  left,
  total,
  paused,
  muted,
  onPause,
  onAdd,
  onSkip,
  onMute,
}: {
  left: number;
  total: number;
  paused: boolean;
  muted: boolean;
  onPause: () => void;
  onAdd: () => void;
  onSkip: () => void;
  onMute: () => void;
}) {
  const t = useT();
  const ending = left === 0;
  const button =
    'flex min-h-10 items-center justify-center rounded-full bg-white/15 px-3 text-sm font-bold text-white hover:bg-white/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';
  return (
    <div
      role="timer"
      aria-live="off"
      aria-label={t('Rest, {0} left', formatClock(left))}
      className={`relative mb-3 overflow-hidden rounded-2xl bg-primary px-3 py-2.5 text-white shadow-lg transition-all duration-500 ${
        ending ? 'pointer-events-none translate-y-6 opacity-0' : ''
      }`}
    >
      <span
        aria-hidden="true"
        className="absolute inset-y-0 left-0 bg-white/15 transition-[width] duration-1000 ease-linear"
        style={{ width: `${total > 0 ? Math.min(100, (left / total) * 100) : 0}%` }}
      />
      <div className="relative flex items-center gap-2">
        <span className="text-[11px] font-bold uppercase tracking-[0.18em] text-white/85">{t('Rest')}</span>
        <button type="button" onClick={onMute} aria-pressed={muted} aria-label={muted ? t('Sound and vibration off') : t('Sound and vibration on')} className={button}>
          <Icon name="bell" size={16} className={muted ? 'opacity-50' : ''} />
          {muted ? <span className="sr-only">{t('muted')}</span> : null}
        </button>
        <span className="flex-1 text-center text-2xl font-bold tabular-nums">{formatClock(left)}</span>
        <button type="button" onClick={onPause} aria-label={paused ? t('Resume rest') : t('Pause rest')} className={button}>
          {paused ? '▶' : '❚❚'}
        </button>
        <button type="button" onClick={onAdd} className={button}>
          +15s
        </button>
        <button type="button" onClick={onSkip} className={button}>
          {t('Skip')}
        </button>
      </div>
    </div>
  );
}
