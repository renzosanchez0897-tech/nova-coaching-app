// A ring that shows a percentage from 0 to 100. The number is printed in the middle, so the value is not only in the color.
export function RingGauge({ percent, label, size = 96 }: { percent: number; label: string; size?: number }) {
  const value = Math.max(0, Math.min(100, Math.round(percent)));
  const radius = (size - 10) / 2;
  const circumference = 2 * Math.PI * radius;
  return (
    <div role="img" aria-label={`${label}: ${value}%`} className="relative inline-block" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="var(--color-line)" strokeWidth={8} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--color-accent)"
          strokeWidth={8}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - value / 100)}
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-lg font-semibold text-ink">{value}%</span>
    </div>
  );
}
