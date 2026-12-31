'use client';

import { useId } from 'react';
import { useT } from '#language';

// A labelled slider that shows its value on the right ("7/10", "7.5h"). With `value` null it is not set yet: it shows
// "–" and the first touch or key sets it.
export function ScaleSlider({
  label,
  value,
  min,
  max,
  step = 1,
  format,
  onChange,
  error,
}: {
  label: string;
  value: number | null;
  min: number;
  max: number;
  step?: number;
  format: (value: number | null) => string;
  onChange: (value: number) => void;
  error?: string;
}) {
  const t = useT();
  const id = useId();
  const shown = format(value);
  const unset = value === null;
  const middle = Math.round((min + max) / 2 / step) * step;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-[15px] font-semibold text-[var(--ink)]">
          {label}
        </label>
        <span aria-hidden="true" className={`text-[15px] font-bold tabular-nums ${unset ? 'text-[var(--ink-3)]' : 'text-[var(--brand-text)]'}`}>
          {shown}
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value ?? middle}
        aria-valuetext={unset ? t('Not set') : shown}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(event) => onChange(Number(event.currentTarget.value))}
        // A slider that is not set yet takes its first value from a tap on the middle, which fires no change.
        onPointerUp={(event) => {
          if (unset) onChange(Number(event.currentTarget.value));
        }}
        className={`mt-1 h-11 w-full cursor-pointer accent-[var(--brand)] ${unset ? 'opacity-50' : ''}`}
      />
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-sm text-[var(--bad-text)]">
          {t(error)}
        </p>
      ) : null}
    </div>
  );
}
