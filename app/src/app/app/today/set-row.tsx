'use client';

import { useState, useTransition } from 'react';
import { logSet } from '@/app/_actions/logging';
import { buttonClass, inputClass, secondaryButtonClass } from '@/components/styles';
import { useT } from '#language';

type SetValues = { reps: string; weight: string; done: boolean; rpe: string };

// One logged set. Done saves at once. Reps and weight save when the field loses focus.
// A failed save keeps what was typed, shows the error on this set, and offers Retry.
export function SetRow({
  assignmentExerciseId,
  setNumber,
  unit,
  initial,
  askRpe = false,
}: {
  assignmentExerciseId: string;
  setNumber: number;
  unit: string;
  initial: SetValues;
  // The coach asked for a rating of each set, from 1 to 10.
  askRpe?: boolean;
}) {
  const t = useT();
  const [values, setValues] = useState<SetValues>(initial);
  const [saved, setSaved] = useState<SetValues>(initial);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [lastAttempt, setLastAttempt] = useState<SetValues | null>(null);
  const idBase = `set-${assignmentExerciseId}-${setNumber}`;

  function save(next: SetValues) {
    if (next.done && next.reps.trim() === '') {
      setError('Enter reps before marking the set done.');
      return;
    }
    setLastAttempt(next);
    setError(null);
    startTransition(async () => {
      const result = await logSet({
        assignmentExerciseId,
        setNumber,
        reps: next.reps,
        weight: next.weight,
        done: next.done,
        rpe: next.rpe,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setSaved(next);
      setValues(next);
    });
  }

  function onBlurField() {
    if (values.reps !== saved.reps || values.weight !== saved.weight) {
      save({ ...values, done: saved.done });
    }
  }

  return (
    <div className="space-y-2 rounded-md border border-neutral-200 bg-neutral-50 p-3">
      <p className="font-medium text-neutral-900">{t('Set {0}', setNumber)}</p>
      <div className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
        <div>
          <label htmlFor={`${idBase}-reps`} className="block text-sm text-neutral-800">
            {t('Reps done')}
          </label>
          <input
            id={`${idBase}-reps`}
            type="text"
            inputMode="numeric"
            value={values.reps}
            onChange={(event) => setValues({ ...values, reps: event.target.value })}
            onBlur={onBlurField}
            disabled={isPending}
            className={inputClass}
          />
        </div>
        <div>
          <label htmlFor={`${idBase}-weight`} className="block text-sm text-neutral-800">
            {t('Weight ({0}, optional)', unit)}
          </label>
          <input
            id={`${idBase}-weight`}
            type="text"
            inputMode="decimal"
            value={values.weight}
            onChange={(event) => setValues({ ...values, weight: event.target.value })}
            onBlur={onBlurField}
            disabled={isPending}
            className={inputClass}
          />
        </div>
        <button
          type="button"
          aria-pressed={saved.done}
          onClick={() => save({ ...values, done: !saved.done })}
          disabled={isPending}
          className={saved.done ? buttonClass : secondaryButtonClass}
        >
          {saved.done ? (
            <>
              <span aria-hidden="true">✓ </span>{t('Done')}
            </>
          ) : (
            t('Done')
          )}
        </button>
      </div>
      {askRpe ? (
        <div>
          <label htmlFor={`${idBase}-rpe`} className="block text-sm text-neutral-800">
            {t('How hard was it? (RPE 1 to 10)')}
          </label>
          <select
            id={`${idBase}-rpe`}
            value={values.rpe}
            onChange={(event) => {
              const next = { ...values, rpe: event.target.value };
              setValues(next);
              save({ ...next, done: saved.done });
            }}
            disabled={isPending}
            className={inputClass}
          >
            <option value="">{t('Not rated')}</option>
            {Array.from({ length: 10 }, (_, index) => index + 1).map((value) => (
              <option key={value} value={String(value)}>
                {value}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      {error ? (
        <div className="flex flex-wrap items-center gap-3">
          <p role="alert" className="text-sm text-red-700">
            {t(error)}
          </p>
          {lastAttempt ? (
            <button type="button" onClick={() => save(lastAttempt)} className={secondaryButtonClass}>
              {t('Retry')}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
