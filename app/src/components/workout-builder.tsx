'use client';

import { useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { saveWorkout } from '@/app/_actions/workouts';
import { moveItem, REST_DEFAULT, validateWorkout, type WorkoutRowInput } from '@/lib/workout';
import { Field } from './field';
import { buttonClass, cardClass, inputClass, secondaryButtonClass } from './styles';
import { useT } from '#language';

type ExerciseOption = { id: string; name: string; muscleGroup: string };
type KeyedRow = WorkoutRowInput & { key: number };

// Errors from the last save attempt. Cleared when the next save starts.
type Errors = {
  error?: string;
  nameError?: string;
  notesError?: string;
  formError?: string;
  rowErrors: Record<number, string>;
};

function blankRow(key: number): KeyedRow {
  return { key, exerciseId: '', sets: '3', reps: '8-10', restSeconds: String(REST_DEFAULT) };
}

export function WorkoutBuilder({
  workoutId,
  initialName,
  initialNotes,
  initialRows,
  exercises,
}: {
  workoutId: string | null;
  initialName: string;
  initialNotes: string;
  initialRows: WorkoutRowInput[];
  exercises: ExerciseOption[];
}) {
  const t = useT();
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const nextKey = useRef(initialRows.length);
  const [name, setName] = useState(initialName);
  const [notes, setNotes] = useState(initialNotes);
  const [rows, setRows] = useState<KeyedRow[]>(() =>
    initialRows.length > 0 ? initialRows.map((row, key) => ({ ...row, key })) : [blankRow(0)],
  );
  const [errors, setErrors] = useState<Errors | null>(null);
  const [saved, setSaved] = useState(false);

  function changeRows(next: KeyedRow[]) {
    setRows(next);
    setSaved(false);
  }

  function updateRow(index: number, patch: Partial<WorkoutRowInput>) {
    changeRows(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }

  function addRow() {
    nextKey.current += 1;
    changeRows([...rows, blankRow(nextKey.current)]);
  }

  function onSave() {
    setSaved(false);
    const checked = validateWorkout({ name, notes, rows });
    if (!checked.ok) {
      setErrors({
        nameError: checked.nameError,
        notesError: checked.notesError,
        formError: checked.formError,
        rowErrors: checked.rowErrors,
      });
      return;
    }
    setErrors(null);
    startTransition(async () => {
      const response = await saveWorkout({
        workoutId,
        name,
        notes,
        rows: rows.map(({ exerciseId, sets, reps, restSeconds }) => ({ exerciseId, sets, reps, restSeconds })),
      });
      if (!response.ok) {
        setErrors({
          error: response.error,
          nameError: response.nameError,
          notesError: response.notesError,
          formError: response.formError,
          rowErrors: response.rowErrors ?? {},
        });
        return;
      }
      if (workoutId === null) {
        router.replace(`/coach/workouts/${response.id}`);
      } else {
        setSaved(true);
      }
    });
  }

  return (
    <div className="space-y-6">
      <div className={`${cardClass} space-y-4`}>
        <Field id="workout-name" label={t('Workout name')} error={errors?.nameError}>
          <input
            id="workout-name"
            type="text"
            maxLength={80}
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              setSaved(false);
            }}
            className={inputClass}
          />
        </Field>
        <Field id="workout-notes" label={t('Notes (optional)')} error={errors?.notesError}>
          <textarea
            id="workout-notes"
            rows={3}
            maxLength={1000}
            value={notes}
            onChange={(event) => {
              setNotes(event.target.value);
              setSaved(false);
            }}
            className={inputClass}
          />
        </Field>
      </div>

      <section aria-labelledby="exercises-title" className="space-y-4">
        <h2 id="exercises-title" className="text-lg font-semibold">
          {t('Exercises')}
        </h2>
        {errors?.formError ? (
          <p role="alert" className="text-sm text-red-700">
            {t(errors.formError)}
          </p>
        ) : null}
        <ol className="space-y-4">
          {rows.map((row, index) => {
            const label = t('Exercise {0}', index + 1);
            const rowError = errors?.rowErrors[index];
            return (
              <li key={row.key} className={`${cardClass} space-y-3`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-semibold text-neutral-900">{label}</h3>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      aria-label={t('Move {0} up', label)}
                      disabled={index === 0}
                      onClick={() => changeRows(moveItem(rows, index, -1))}
                      className={secondaryButtonClass}
                    >
                      {t('Up')}
                    </button>
                    <button
                      type="button"
                      aria-label={t('Move {0} down', label)}
                      disabled={index === rows.length - 1}
                      onClick={() => changeRows(moveItem(rows, index, 1))}
                      className={secondaryButtonClass}
                    >
                      {t('Down')}
                    </button>
                    <button
                      type="button"
                      aria-label={t('Remove {0}', label)}
                      onClick={() => changeRows(rows.filter((_, i) => i !== index))}
                      className={secondaryButtonClass}
                    >
                      {t('Remove')}
                    </button>
                  </div>
                </div>
                <Field id={`row-${row.key}-exercise`} label={t('Exercise')}>
                  <select
                    id={`row-${row.key}-exercise`}
                    value={row.exerciseId}
                    onChange={(event) => updateRow(index, { exerciseId: event.target.value })}
                    className={inputClass}
                  >
                    <option value="">{t('Choose an exercise')}</option>
                    {exercises.map((exercise) => (
                      <option key={exercise.id} value={exercise.id}>
                        {exercise.name} ({t(exercise.muscleGroup)})
                      </option>
                    ))}
                  </select>
                </Field>
                <div className="grid grid-cols-3 gap-3">
                  <Field id={`row-${row.key}-sets`} label={t('Sets')}>
                    <input
                      id={`row-${row.key}-sets`}
                      type="text"
                      inputMode="numeric"
                      value={row.sets}
                      onChange={(event) => updateRow(index, { sets: event.target.value })}
                      className={inputClass}
                    />
                  </Field>
                  <Field id={`row-${row.key}-reps`} label={t('Reps')}>
                    <input
                      id={`row-${row.key}-reps`}
                      type="text"
                      maxLength={20}
                      value={row.reps}
                      onChange={(event) => updateRow(index, { reps: event.target.value })}
                      className={inputClass}
                    />
                  </Field>
                  <Field id={`row-${row.key}-rest`} label={t('Rest (s)')}>
                    <input
                      id={`row-${row.key}-rest`}
                      type="text"
                      inputMode="numeric"
                      value={row.restSeconds}
                      onChange={(event) => updateRow(index, { restSeconds: event.target.value })}
                      className={inputClass}
                    />
                  </Field>
                </div>
                {rowError ? (
                  <p role="alert" className="text-sm text-red-700">
                    {t(rowError)}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ol>
        {rows.length === 0 ? <p className="text-neutral-700">{t('No exercises yet. Add one below.')}</p> : null}
        <button type="button" onClick={addRow} className={secondaryButtonClass}>
          {t('Add exercise')}
        </button>
      </section>

      {errors?.error ? (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">
          {t(errors.error)}
        </p>
      ) : null}
      {saved ? (
        <p role="status" className="rounded-md bg-primary-soft px-3 py-2 text-sm text-primary">
          {t('Workout saved.')}
        </p>
      ) : null}

      <button type="button" onClick={onSave} disabled={isPending} className={buttonClass}>
        {isPending ? t('Saving...') : t('Save workout')}
      </button>
    </div>
  );
}
