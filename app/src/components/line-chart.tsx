import { cardClass, sectionTitleClass } from '@/components/styles';
import { useT } from '#language';

export type ChartPoint = { date: string; value: number };

// A line of one value over the weeks, drawn as SVG. Shows the latest value, the change since the first week, and the last
// six weeks as text, so the numbers are readable without the picture.
export function LineChart({ title, unit, points, decimals }: { title: string; unit: string; points: ChartPoint[]; decimals: number }) {
  const t = useT();
  const id = `${title.toLowerCase().replace(/\s+/g, '-')}-title`;
  if (points.length === 0) {
    return (
      <section className={`${cardClass} space-y-2`} aria-labelledby={id}>
        <h2 id={id} className={sectionTitleClass}>
          {title}
        </h2>
        <p className="text-sm text-neutral-700">{t('Nothing sent yet.')}</p>
      </section>
    );
  }

  const width = 320;
  const height = 140;
  const pad = 14;
  const values = points.map((point) => point.value);
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (max === min) {
    min -= 1;
    max += 1;
  }
  const x = (index: number) => (points.length === 1 ? width / 2 : pad + (index * (width - 2 * pad)) / (points.length - 1));
  const y = (value: number) => height - pad - ((value - min) / (max - min)) * (height - 2 * pad);
  const line = points.map((point, index) => `${index === 0 ? 'M' : 'L'}${x(index).toFixed(1)},${y(point.value).toFixed(1)}`).join(' ');

  const first = points[0];
  const last = points[points.length - 1];
  const change = last.value - first.value;
  const format = (value: number) => value.toFixed(decimals);
  const recent = points.slice(-6).reverse();

  return (
    <section className={`${cardClass} space-y-3`} aria-labelledby={id}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id={id} className={sectionTitleClass}>
          {title}
        </h2>
        <p className="text-sm font-medium text-neutral-900">
          {t('Latest {0} {1}', format(last.value), unit)}
        </p>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={t('{0}, {1} weeks, from {2} to {3} {4}', title, points.length, format(first.value), format(last.value), unit)}
        className="h-36 w-full"
      >
        {points.length > 1 ? <path d={line} fill="none" strokeWidth="2" strokeLinejoin="round" className="stroke-primary" /> : null}
        {points.map((point, index) => (
          <circle key={point.date} cx={x(index)} cy={y(point.value)} r="3.5" className="fill-primary" />
        ))}
      </svg>
      <p className="text-sm text-neutral-700">
        {points.length > 1
          ? t('{0}{1} {2} since the week of {3}', change >= 0 ? '+' : '', format(change), unit, first.date)
          : t('Only one week so far, the week of {0}', first.date)}
      </p>
      <ul className="space-y-1 text-sm text-neutral-800">
        {recent.map((point) => (
          <li key={point.date}>
            {t('Week of {0}: {1} {2}', point.date, format(point.value), unit)}
          </li>
        ))}
      </ul>
    </section>
  );
}
