'use client';

import type { WeightUnit } from '@/lib/constants';
import { formatClock } from '@/lib/workout-session';
import { BottomSheet } from './bottom-sheet';
import { useT } from '#language';

export type WorkoutSummary = { seconds: number; sets: number; total: number; volume: number; records: { name: string; weight: number }[] };

const COLOURS = ['#2dd4bf', '#5eead4', '#a78bfa', '#fbbf24', '#ffffff'];

// A small confetti burst: 24 pieces fly out from the top of the sheet once. Skipped when reduced motion is on (CSS).
function Confetti() {
  return (
    <span aria-hidden="true" className="client-confetti pointer-events-none absolute inset-x-0 top-0 h-0">
      {Array.from({ length: 24 }, (_, index) => {
        const angle = (index / 24) * Math.PI * 2;
        const distance = 70 + (index % 5) * 18;
        return (
          <span
            key={index}
            style={{
              left: '50%',
              background: COLOURS[index % COLOURS.length],
              ['--dx' as string]: `${Math.round(Math.cos(angle) * distance)}px`,
              ['--dy' as string]: `${Math.round(Math.sin(angle) * distance * 0.7 + 60)}px`,
              ['--spin' as string]: `${(index % 2 === 0 ? 1 : -1) * (180 + index * 20)}deg`,
            }}
          />
        );
      })}
    </span>
  );
}

// The summary after Log workout: time, sets, total volume and any new personal records.
export function FinishSheet({
  summary,
  unit,
  onDone,
  onKeepLogging,
}: {
  summary: WorkoutSummary | null;
  unit: WeightUnit;
  onDone: () => void;
  onKeepLogging: () => void;
}) {
  const t = useT();
  return (
    <BottomSheet open={summary !== null} onClose={onKeepLogging} eyebrow={t('Workout logged')} title={t('Nice work 💪')}>
      {summary ? (
        <div className="relative space-y-5">
          {summary.sets > 0 ? <Confetti /> : null}
          <dl className="grid grid-cols-3 gap-2 text-center">
            {[
              { label: t('Time'), value: formatClock(summary.seconds) },
              { label: t('Sets'), value: `${summary.sets}/${summary.total}` },
              { label: t('Volume · {0}', unit), value: summary.volume.toLocaleString(t.locale) },
            ].map((stat) => (
              <div key={stat.label} className="rounded-2xl bg-[var(--brand-tint)] px-2 py-3">
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-3)]">{t(stat.label)}</dt>
                <dd className="mt-1 text-xl font-bold tabular-nums text-[var(--ink)]">{stat.value}</dd>
              </div>
            ))}
          </dl>
          {summary.records.length > 0 ? (
            <section aria-labelledby="records-title" className="space-y-2">
              <h3 id="records-title" className="client-label">
                {t('New personal records')}
              </h3>
              <ul className="space-y-2">
                {summary.records.map((record) => (
                  <li key={record.name} className="flex items-center justify-between rounded-2xl border border-[var(--card-line)] px-4 py-3">
                    <span className="font-semibold text-[var(--ink)]">🏆 {record.name}</span>
                    <span className="font-bold tabular-nums text-[var(--brand-text)]">
                      {record.weight} {unit}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {summary.sets < summary.total ? (
            <p className="text-sm text-[var(--ink-3)]">
              {t('{0} {1} not ticked. Your coach sees the sets you logged.', summary.total - summary.sets, summary.total - summary.sets === 1 ? t('set was') : t('sets were'))}
            </p>
          ) : null}
          <div className="space-y-2 pb-1">
            <button type="button" onClick={onDone} className="bg-primary flex min-h-12 w-full items-center justify-center rounded-full font-bold text-white">
              {t('Done')}
            </button>
            <button type="button" onClick={onKeepLogging} className="min-h-11 w-full rounded-full border border-[var(--card-line)] text-sm font-semibold text-[var(--ink-2)]">
              {t('Keep logging')}
            </button>
          </div>
        </div>
      ) : null}
    </BottomSheet>
  );
}
