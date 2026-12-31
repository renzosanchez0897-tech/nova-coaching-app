import { formatSteps } from '@/lib/steps';
import { weekdayName } from '@/lib/today';
import { useT } from '#language';

// The week as bars, Monday to Sunday, with a dashed line at the goal. Plain SVG. Days after today have no bar yet.
export function StepsWeekChart({ week, goal, today }: { week: { day: string; steps: number | null }[]; goal: number; today: string }) {
  const t = useT();
  const width = 280;
  const height = 130;
  const bottom = 22;
  const top = 8;
  const plot = height - bottom - top;
  const highest = Math.max(goal, ...week.map((item) => item.steps ?? 0), 1);
  const barWidth = 24;
  const gap = (width - barWidth * week.length) / (week.length + 1);
  const yFor = (value: number) => height - bottom - (value / highest) * plot;
  const goalY = yFor(goal);

  const summary = week
    .map((item) => `${t(weekdayName(item.day))} ${item.steps === null ? t('nothing logged') : formatSteps(item.steps, t.locale)}`)
    .join(', ');

  return (
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={t('Steps this week: {0}. Goal {1}.', t(summary), formatSteps(goal, t.locale))} className="h-36 w-full">
      <line x1={0} x2={width} y1={goalY} y2={goalY} strokeDasharray="4 4" strokeWidth={1} className="stroke-neutral-500" />
      {week.map((item, index) => {
        const x = gap + index * (barWidth + gap);
        const label = t(weekdayName(item.day)).charAt(0);
        if (item.day > today) {
          return (
            <text key={item.day} x={x + barWidth / 2} y={height - 6} textAnchor="middle" className="fill-neutral-600 text-[11px]">
              {label}
            </text>
          );
        }
        const value = item.steps ?? 0;
        const barTop = item.steps === null ? height - bottom - 2 : yFor(value);
        const isToday = item.day === today;
        return (
          <g key={item.day}>
            <rect
              x={x}
              y={barTop}
              width={barWidth}
              height={item.steps === null ? 2 : height - bottom - barTop}
              rx={3}
              className={item.steps === null ? 'fill-neutral-300' : isToday ? 'fill-primary' : 'fill-primary/40'}
            />
            <text x={x + barWidth / 2} y={height - 6} textAnchor="middle" className="fill-neutral-700 text-[11px] font-medium">
              {label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
