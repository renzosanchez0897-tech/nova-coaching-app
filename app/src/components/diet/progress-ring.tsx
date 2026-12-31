import type { ReactNode } from 'react';

// A round gauge. The arc fills clockwise from the top up to the percent given. The label is read by screen readers.
export function ProgressRing({
  percent,
  size = 160,
  stroke = 12,
  over = false,
  label,
  children,
}: {
  percent: number;
  size?: number;
  stroke?: number;
  over?: boolean;
  label: string;
  children?: ReactNode;
}) {
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const filled = Math.min(100, Math.max(0, percent));
  const offset = circumference * (1 - filled / 100);

  return (
    <div role="img" aria-label={label} className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" strokeWidth={stroke} className="stroke-line" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className={over ? 'stroke-warn' : 'stroke-accent'}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center px-2 text-center">{children}</div>
    </div>
  );
}
