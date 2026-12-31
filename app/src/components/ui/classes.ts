// Shared class names for the primitives. A plain module, no 'use client', so server and client components can use it.

export const focusRing = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent';

export const buttonBase = `inline-flex min-h-11 items-center justify-center gap-2 rounded-[var(--radius-control)] px-4 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${focusRing}`;

export const buttonVariants = {
  primary: 'bg-accent text-white hover:brightness-95',
  secondary: 'border border-line bg-surface text-ink hover:bg-canvas',
  // For a main action that repeats on every card of a list, so the list does not turn into a wall of strong buttons.
  soft: 'bg-accent-soft text-accent hover:brightness-95',
  ghost: 'text-ink hover:bg-canvas',
  danger: 'bg-bad text-white hover:brightness-95',
} as const;

export const cardSurface =
  'rounded-[var(--radius-card)] border border-line bg-surface shadow-[inset_0_1px_0_rgba(255,255,255,0.8)]';

export const monoLabel = 'font-mono text-[11px] uppercase tracking-[0.12em] text-muted';

export const badgeTones = {
  neutral: 'bg-canvas text-muted border-line',
  accent: 'bg-accent-soft text-accent border-accent/40',
  good: 'bg-good/10 text-good border-good/40',
  warn: 'bg-warn/10 text-warn border-warn/40',
  bad: 'bg-bad/10 text-bad border-bad/40',
} as const;
