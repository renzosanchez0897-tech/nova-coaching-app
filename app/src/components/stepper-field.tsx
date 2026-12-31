'use client';

import { useId, useState } from 'react';
import { inputClass } from '@/components/styles';
import { useT } from '#language';

// A number with a − and a + button beside it, so a phone can change it with a tap. The number can still be typed.
// The value is sent as the form's field, the same as a plain text box would send it.
export function StepperField({
  name,
  label,
  step,
  min,
  max,
  decimals,
  initial,
  hint,
  error,
}: {
  name: string;
  label: string;
  step: number;
  min: number;
  max: number;
  decimals: number;
  initial: string;
  hint?: string;
  error?: string;
}) {
  const t = useT();
  const id = useId();
  const [value, setValue] = useState(initial);

  function nudge(direction: 1 | -1) {
    const current = Number(value);
    const base = value.trim() === '' || Number.isNaN(current) ? 0 : current;
    const next = Math.min(max, Math.max(min, base + direction * step));
    setValue(String(Number(next.toFixed(decimals))));
  }

  const buttonClass = 'h-12 w-12 shrink-0 rounded-md border border-neutral-300 bg-white text-xl font-medium text-neutral-900';

  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-sm font-medium text-neutral-800">
        {label}
      </label>
      {hint ? <p className="text-sm text-neutral-700">{t(hint)}</p> : null}
      <div className="flex items-center gap-2">
        <button type="button" aria-label={t('Less: {0}', label)} onClick={() => nudge(-1)} className={buttonClass}>
          −
        </button>
        <input id={id} name={name} type="text" inputMode="decimal" value={value} onChange={(event) => setValue(event.target.value)} className={`${inputClass} text-center`} />
        <button type="button" aria-label={t('More: {0}', label)} onClick={() => nudge(1)} className={buttonClass}>
          +
        </button>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-red-700">
          {t(error)}
        </p>
      ) : null}
    </div>
  );
}
