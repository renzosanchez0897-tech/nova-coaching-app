'use client';

import Link from 'next/link';
import { useEffect, useRef } from 'react';
import { useT } from '#language';

export type DayChip = { id: string; number: number; name: string; day: string; done: boolean };

// The row of day chips on the training plan: "1 Pull", "2 Push"... with the date under each. It scrolls sideways, and
// the chosen chip (white, label in the primary colour) is brought into view when the page opens. The white is written
// as a hex value: the client theme turns the plain "bg-white" class into the card colour.
export function DayChips({ chips, selected, date }: { chips: DayChip[]; selected: string; date: string }) {
  const t = useT();
  const active = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    active.current?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [selected]);

  return (
    <nav aria-label={t('Workouts in your plan')} className="-mx-4 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      <ul className="flex w-max gap-2">
        {chips.map((chip) => {
          const isSelected = chip.id === selected;
          return (
            <li key={chip.id}>
              <Link
                ref={isSelected ? active : undefined}
                href={`/app/workouts?date=${date}&w=${chip.id}`}
                replace
                scroll={false}
                aria-current={isSelected ? 'true' : undefined}
                className={`flex min-h-14 min-w-[4.5rem] max-w-[11rem] flex-col justify-center rounded-2xl border px-3.5 py-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${
                  isSelected ? 'border-white bg-[#ffffff] text-[var(--brand-strong)]' : 'border-white/20 bg-white/10 text-white hover:bg-white/20'
                }`}
              >
                <span className="flex items-center gap-1.5 truncate text-[15px] font-bold">
                  <span className={isSelected ? 'text-[var(--brand-strong)]' : 'text-white/95'}>{chip.number}</span>
                  <span className="truncate">{t(chip.name)}</span>
                  {chip.done ? <span aria-label={t('done')}>✓</span> : null}
                </span>
                <span className={`text-[11px] font-semibold uppercase tracking-wider ${isSelected ? 'text-[var(--brand-strong)]' : 'text-white/95'}`}>{chip.day}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
