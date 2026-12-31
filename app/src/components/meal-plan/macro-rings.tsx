'use client';

import { useState, type ReactNode } from 'react';
import { cardClass, sectionTitleClass } from '@/components/styles';
import { macroSplit, shareOfDay, type MacroKey, type MacroTotals } from '@/lib/meal-plan/macro-split';
import { useT } from '#language';

// The diet totals: what the foods in the plan add up to, as a ring split by protein, carbs and fat calories.
// Hover or focus a part of the ring (or its row) to read it in the middle; click to keep it there. The list on the
// right switches the ring between the whole day and one meal.

export type MacroScope = { id: string; label: string; totals: MacroTotals };

// Categorical slots 1-3, stepped for the dark card surface and checked for colorblind separation and contrast.
const MACRO_COLOR: Record<MacroKey, string> = { protein: '#338ced', carbs: '#e76624', fat: '#00a888' };
const MACRO_LABEL: Record<MacroKey, string> = { protein: 'Protein', carbs: 'Carbs', fat: 'Fat' };

const SIZE = 240;
const CENTER = SIZE / 2;
const RADIUS = 80;
const STROKE = 22;
const GAP = 3; // px of card surface between two parts of the ring
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

// The ring and its list of macros, side by side in the parent's grid. `caption` is the text under the calories in the
// middle, and `children` the line under the list. `compact` is for cards that stand next to each other.
export function MacroBreakdown({ totals, scopeLabel, caption, compact = false, children }: { totals: MacroTotals; scopeLabel: string; caption: string; compact?: boolean; children?: ReactNode }) {
  const t = useT();
  const [pinned, setPinned] = useState<MacroKey | null>(null);
  const [hovered, setHovered] = useState<MacroKey | null>(null);

  const split = macroSplit(totals);
  const empty = split.every((s) => s.kcal === 0);
  // With no foods there is nothing to single out: the middle keeps showing the calories.
  const active = empty ? null : (hovered ?? pinned);
  const activeShare = active ? split.find((s) => s.key === active) : undefined;

  const summary = empty
    ? `${scopeLabel}: no foods yet.`
    : `${scopeLabel}: ${Math.round(totals.kcal)} kcal. ${split.map((s) => `${MACRO_LABEL[s.key]} ${s.grams} g, ${s.pct}% of calories`).join('; ')}.`;

  return (
    <>
      <svg
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        className="mx-auto h-56 w-56 sm:h-60 sm:w-60"
        role="img"
        aria-label={t(summary)}
        onMouseLeave={() => setHovered(null)}
      >
        <circle cx={CENTER} cy={CENTER} r={RADIUS} fill="none" stroke="currentColor" strokeOpacity={0.12} strokeWidth={STROKE} />
        {split.map((share) => {
          const length = (share.to - share.from) * CIRCUMFERENCE;
          if (length <= GAP) return null;
          const dash = `${length - GAP} ${CIRCUMFERENCE}`;
          const offset = -(share.from * CIRCUMFERENCE + GAP / 2);
          const dimmed = active !== null && active !== share.key;
          return (
            <g key={share.key} transform={`rotate(-90 ${CENTER} ${CENTER})`}>
              <circle
                cx={CENTER}
                cy={CENTER}
                r={RADIUS}
                fill="none"
                stroke={MACRO_COLOR[share.key]}
                strokeWidth={active === share.key ? STROKE + 6 : STROKE}
                strokeDasharray={dash}
                strokeDashoffset={offset}
                opacity={dimmed ? 0.3 : 1}
                style={{ transition: 'opacity 150ms, stroke-width 150ms' }}
              />
              {/* A wider, invisible ring on top makes each part easy to hover. */}
              <circle
                cx={CENTER}
                cy={CENTER}
                r={RADIUS}
                fill="none"
                stroke="transparent"
                strokeWidth={STROKE + 18}
                strokeDasharray={dash}
                strokeDashoffset={offset}
                pointerEvents="stroke"
                className="cursor-pointer"
                onMouseEnter={() => setHovered(share.key)}
                onClick={() => setPinned((current) => (current === share.key ? null : share.key))}
              />
            </g>
          );
        })}
        {split.map((share) => {
          if (share.pct < 6) return null;
          const angle = ((share.from + share.to) / 2) * 2 * Math.PI - Math.PI / 2;
          const r = RADIUS + STROKE / 2 + 14;
          return (
            <text
              key={`label-${share.key}`}
              x={CENTER + r * Math.cos(angle)}
              y={CENTER + r * Math.sin(angle)}
              textAnchor="middle"
              dominantBaseline="middle"
              className="fill-current text-[11px] font-medium text-neutral-700"
              aria-hidden="true"
            >
              {share.pct}%
            </text>
          );
        })}
        <g aria-hidden="true" className="fill-current">
          {activeShare ? (
            <>
              <text x={CENTER} y={CENTER - 18} textAnchor="middle" className="text-[13px] text-neutral-700">
                {t(MACRO_LABEL[activeShare.key])}
              </text>
              <text x={CENTER} y={CENTER + 8} textAnchor="middle" className="text-[28px] font-semibold text-neutral-900">
                {activeShare.grams} g
              </text>
              <text x={CENTER} y={CENTER + 30} textAnchor="middle" className="text-[12px] text-neutral-700">
                {activeShare.kcal} kcal · {activeShare.pct}%
              </text>
            </>
          ) : (
            <>
              <text x={CENTER} y={CENTER + 4} textAnchor="middle" className="text-[34px] font-semibold text-neutral-900">
                {Math.round(totals.kcal)}
              </text>
              <text x={CENTER} y={CENTER + 28} textAnchor="middle" className="text-[13px] text-neutral-700">
                {t(caption)}
              </text>
            </>
          )}
        </g>
      </svg>

      <div className="space-y-2">
        <ul className="space-y-2" aria-label={t('Macros for {0}', t(scopeLabel))}>
          {split.map((share) => (
            <li key={share.key}>
              <button
                type="button"
                aria-pressed={pinned === share.key}
                onMouseEnter={() => setHovered(share.key)}
                onMouseLeave={() => setHovered(null)}
                onFocus={() => setHovered(share.key)}
                onBlur={() => setHovered(null)}
                onClick={() => setPinned((current) => (current === share.key ? null : share.key))}
                className={`flex w-full items-center rounded-md border py-2 text-left transition-colors ${compact ? 'gap-2 px-2' : 'gap-3 px-3'} ${
                  active === share.key ? 'border-neutral-400 bg-neutral-100' : 'border-neutral-200 hover:bg-neutral-50'
                }`}
              >
                <span aria-hidden="true" className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: MACRO_COLOR[share.key] }} />
                <span className="flex-1 font-medium text-neutral-900">{t(MACRO_LABEL[share.key])}</span>
                <span className="text-sm tabular-nums text-neutral-900">{share.grams} g</span>
                <span className={`${compact ? 'w-16' : 'w-20'} text-right text-sm tabular-nums text-neutral-700`}>{share.kcal} kcal</span>
                <span className={`${compact ? 'w-9' : 'w-12'} text-right text-sm font-medium tabular-nums text-neutral-900`}>{share.pct}%</span>
              </button>
            </li>
          ))}
        </ul>
        {children}
      </div>
    </>
  );
}

export function MacroRings({ day, meals, menuLabel }: { day: MacroTotals; meals: MacroScope[]; menuLabel: string }) {
  const t = useT();
  const [scopeId, setScopeId] = useState('day');
  const scope = meals.find((m) => m.id === scopeId);
  const totals = scope ? scope.totals : day;
  const scopeLabel = scope ? t(scope.label) : t('Whole day');
  const empty = macroSplit(totals).every((s) => s.kcal === 0);

  return (
    <section className={`${cardClass} @container space-y-4`} aria-labelledby="diet-totals-title">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="diet-totals-title" className={sectionTitleClass}>
          {t('Diet totals')}
        </h2>
        <p className="text-sm text-neutral-700">
          {t('What the foods in')} <span className="font-medium text-neutral-900">{t(menuLabel)}</span> {t('add up to.')}
        </p>
      </div>

      {/* The columns follow the width of this box, not of the window: the open food panel takes a third of the page. */}
      <div className="grid items-center gap-6 @xl:grid-cols-[auto_1fr] @4xl:grid-cols-[auto_1fr_minmax(16rem,22rem)]">
        <MacroBreakdown totals={totals} scopeLabel={scopeLabel} caption={`kcal · ${t(scopeLabel)}`}>
          <p className="text-xs text-neutral-700">
            {empty ? t('Add foods to a meal to see the totals.') : t('Percent of the calories from protein, carbs and fat. Click a row or part of the ring to keep it in the middle.')}
          </p>
        </MacroBreakdown>

        <div role="radiogroup" aria-label={t('Show totals for')} className="space-y-1 @xl:col-span-2 @4xl:col-span-1">
          <ScopeOption checked={scopeId === 'day'} onSelect={() => setScopeId('day')} label={t('Whole day')} kcal={day.kcal} />
          {meals.map((meal) => (
            <ScopeOption
              key={meal.id}
              checked={scopeId === meal.id}
              onSelect={() => setScopeId(meal.id)}
              label={t(meal.label)}
              kcal={meal.totals.kcal}
              share={shareOfDay(meal.totals.kcal, day.kcal)}
            />
          ))}
        </div>
      </div>
    </section>
  );
}

function ScopeOption({ checked, onSelect, label, kcal, share }: { checked: boolean; onSelect: () => void; label: string; kcal: number; share?: number }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      onClick={onSelect}
      className={`w-full rounded-md border px-3 py-2 text-left transition-colors ${checked ? 'border-primary bg-primary-soft' : 'border-neutral-200 hover:bg-neutral-50'}`}
    >
      <span className="flex items-baseline justify-between gap-2 text-sm">
        <span className="truncate font-medium text-neutral-900">{label}</span>
        <span className="shrink-0 tabular-nums text-neutral-700">
          {Math.round(kcal)} kcal{share !== undefined ? ` · ${share}%` : ''}
        </span>
      </span>
      {share !== undefined ? (
        <span className="mt-1.5 block h-1 rounded bg-neutral-200" aria-hidden="true">
          <span className="block h-1 rounded bg-turquoise" style={{ width: `${Math.min(100, share)}%` }} />
        </span>
      ) : null}
    </button>
  );
}
