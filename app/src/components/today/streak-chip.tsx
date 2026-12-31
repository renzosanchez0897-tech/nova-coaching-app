import type { ReactNode } from 'react';
import { useT } from '#language';

// The streak as a chip, with the best streak under it. A milestone is a highlighted note with a short burst of colour.
export function StreakChip({
  text,
  best,
  bestLabel,
  milestone,
}: {
  text: string;
  best: number;
  bestLabel: string;
  milestone: string | null;
}) {
  const t = useT();
  return (
    <div className="space-y-2">
      <p className="inline-flex flex-wrap items-center rounded-[var(--radius-chip)] bg-primary-soft px-3 py-1.5 text-sm font-medium text-primary">
        {text}
      </p>
      {best > 0 ? <p className="text-xs text-neutral-600">{t(bestLabel)}</p> : null}
      {milestone ? (
        <div className="relative overflow-hidden rounded-md border border-turquoise bg-accent-soft px-3 py-2 text-sm font-medium text-accent">
          {milestone}
          <CelebrationBurst />
        </div>
      ) : null}
    </div>
  );
}

const PIECES: { left: string; delay: string; color: string }[] = Array.from({ length: 14 }, (_, index) => ({
  left: `${(index * 37) % 96}%`,
  delay: `${(index % 5) * 120}ms`,
  color: ['bg-primary', 'bg-turquoise', 'bg-accent', 'bg-warn'][index % 4],
}));

// A short, decorative burst for a milestone. Motion is turned off for people who ask for less of it.
export function CelebrationBurst(): ReactNode {
  return (
    <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-0 overflow-visible">
      {PIECES.map((piece, index) => (
        <span
          key={index}
          className={`today-confetti-piece absolute top-0 block h-2 w-1.5 rounded-sm ${piece.color}`}
          style={{ left: piece.left, animationDelay: piece.delay }}
        />
      ))}
    </span>
  );
}
