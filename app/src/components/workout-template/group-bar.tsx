'use client';

import { useState } from 'react';
import { inputClass } from '@/components/styles';
import { GROUP_LABEL_MAX, GROUP_PRESETS, GROUP_ROUNDS_MAX } from '@/lib/workout-templates';
import { useT } from '#language';

// Groups the ticked exercises of a day: a warm-up, superset, triset, giant set, circuit or AMRAP, or a label of the coach's
// own, and how many rounds.
export function GroupBar({ selected, onCreate }: { selected: number; onCreate: (label: string, rounds: number) => void }) {
  const t = useT();
  const [label, setLabel] = useState<string>(GROUP_PRESETS[1]);
  const [rounds, setRounds] = useState('3');
  const [error, setError] = useState<string | null>(null);

  if (selected < 2) {
    return <p className="rounded-md bg-neutral-100 px-3 py-2 text-sm text-neutral-800">{t('Tick two or more exercises to group them.')}</p>;
  }

  function create() {
    const text = label.trim();
    const count = Number(rounds);
    if (text === '' || text.length > GROUP_LABEL_MAX) {
      setError(`Name the group, up to ${GROUP_LABEL_MAX} characters.`);
      return;
    }
    if (!Number.isInteger(count) || count < 1 || count > GROUP_ROUNDS_MAX) {
      setError(`Rounds must be a whole number from 1 to ${GROUP_ROUNDS_MAX}.`);
      return;
    }
    setError(null);
    onCreate(text, count);
  }

  return (
    <div className="space-y-3 rounded-lg border border-turquoise bg-accent-soft p-3">
      <p className="text-sm font-medium text-neutral-900">{t('Group {0} exercises', selected)}</p>
      <div role="group" aria-label={t('Group type')} className="flex flex-wrap gap-1">
        {GROUP_PRESETS.map((preset) => (
          <button
            key={preset}
            type="button"
            aria-pressed={label === preset}
            onClick={() => setLabel(preset)}
            className={`min-h-9 rounded-full border px-3 text-sm ${
              label === preset ? 'border-primary bg-primary-soft text-primary' : 'border-neutral-300 bg-white text-neutral-800'
            }`}
          >
            {t(preset)}
          </button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-[1fr_8rem_auto] sm:items-end">
        <label className="block text-sm font-medium text-neutral-800">
          {t('Group name')}
          <input
            type="text"
            value={label}
            maxLength={GROUP_LABEL_MAX}
            onChange={(event) => setLabel(event.target.value)}
            className={inputClass}
          />
        </label>
        <label className="block text-sm font-medium text-neutral-800">
          {t('Rounds')}
          <input type="text" inputMode="numeric" value={rounds} onChange={(event) => setRounds(event.target.value)} className={inputClass} />
        </label>
        <button type="button" onClick={create} className="inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-white">
          {t('Create group')}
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
