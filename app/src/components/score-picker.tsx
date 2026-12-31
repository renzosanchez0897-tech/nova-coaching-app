'use client';

import { useState } from 'react';
import { useT } from '#language';

// A row of number buttons for a score, such as energy from 1 to 10. One tap picks a number; tapping the picked number
// again clears it. The picked number is sent as the form's field, and an empty field means no score.
export function ScorePicker({
  name,
  label,
  min,
  max,
  initial,
  error,
}: {
  name: string;
  label: string;
  min: number;
  max: number;
  initial: string;
  error?: string;
}) {
  const t = useT();
  const [picked, setPicked] = useState(initial);
  const numbers = Array.from({ length: max - min + 1 }, (_, index) => String(min + index));

  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium text-neutral-800">{label}</legend>
      <div className="grid grid-cols-5 gap-2 sm:grid-cols-10">
        {numbers.map((number) => {
          const on = picked === number;
          return (
            <button
              key={number}
              type="button"
              aria-pressed={on}
              onClick={() => setPicked(on ? '' : number)}
              className={`h-12 rounded-md border text-base font-medium ${
                on ? 'border-primary bg-primary text-white' : 'border-neutral-300 bg-white text-neutral-900'
              }`}
            >
              {number}
            </button>
          );
        })}
      </div>
      <input type="hidden" name={name} value={picked} />
      {error ? (
        <p role="alert" className="text-sm text-red-700">
          {t(error)}
        </p>
      ) : null}
    </fieldset>
  );
}
