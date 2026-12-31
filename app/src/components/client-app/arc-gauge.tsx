import type { ReactNode } from 'react';

// A ring gauge open at the bottom: a grey track and an arc in the primary colour, the value in the middle and a
// label under it. The arc fills from 0 to 100 percent. The ring is decoration; the value and label carry the meaning.
export function ArcGauge({ percent, value, label, size = 88 }: { percent: number; value: ReactNode; label: string; size?: number }) {
  const stroke = 10;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const arc = circumference * 0.75;
  const filled = arc * Math.max(0, Math.min(100, percent)) / 100;
  return (
    <figure className="flex min-w-0 flex-col items-center gap-2">
      <div className="relative" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true" className="rotate-[135deg]">
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="var(--track)"
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={`${arc} ${circumference}`}
          />
          {filled > 0 ? (
            <circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke="var(--brand)"
              strokeWidth={stroke}
              strokeLinecap="round"
              strokeDasharray={`${filled} ${circumference}`}
              className="transition-[stroke-dasharray] duration-700 ease-out"
            />
          ) : null}
        </svg>
        <span className="absolute inset-0 flex items-center justify-center px-3 text-center text-lg font-bold leading-tight text-[var(--ink)]">
          {value}
        </span>
      </div>
      <figcaption className="whitespace-nowrap text-center text-[13px] text-[var(--ink-2)] min-[400px]:text-sm">{label}</figcaption>
    </figure>
  );
}
