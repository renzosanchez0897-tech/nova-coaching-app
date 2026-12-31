'use client';

import { useT } from '#language';

export type Who = 'coach' | 'client';

// A sliding switch between the client and the coach side of a page, client first. The page shows the form for the chosen side.
export function WhoSwitch({
  value,
  onChange,
  groupLabel,
  coachLabel,
  clientLabel,
}: {
  value: Who;
  onChange: (who: Who) => void;
  groupLabel: string;
  coachLabel: string;
  clientLabel: string;
}) {
  const t = useT();
  const options: { value: Who; label: string }[] = [
    { value: 'client', label: clientLabel },
    { value: 'coach', label: coachLabel },
  ];

  return (
    <div role="group" aria-label={t(groupLabel)} className="relative grid grid-cols-2 rounded-lg border border-neutral-300 bg-white p-1">
      <span
        aria-hidden="true"
        className={`absolute inset-y-1 left-1 w-[calc(50%-0.25rem)] rounded-md bg-primary transition-transform duration-300 ${value === 'coach' ? 'translate-x-full' : 'translate-x-0'}`}
      />
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className={`relative min-h-11 rounded-md px-1.5 text-sm font-medium transition-colors duration-300 ${value === option.value ? 'text-white' : 'text-neutral-800'}`}
        >
          {t(option.label)}
        </button>
      ))}
    </div>
  );
}
