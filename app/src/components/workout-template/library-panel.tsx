'use client';

import { useDraggable } from '@dnd-kit/core';
import { useRef, useState, useTransition, type RefObject } from 'react';
import { searchExerciseLibrary } from '@/app/_actions/workout-templates';
import { MUSCLE_GROUPS } from '@/lib/constants';
import { LIBRARY_PAGE, SWITCH_TO_WORKOUT_TEXT, type ExerciseType, type LibraryExercise } from '@/lib/workout-templates';
import { NewExerciseDialog } from './new-exercise-dialog';
import { useT } from '#language';

const TYPE_FILTERS: { value: 'all' | ExerciseType; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'strength', label: 'Strength' },
  { value: 'cardio', label: 'Cardio' },
  { value: 'timed', label: 'Timed' },
  { value: 'mobility', label: 'Mobility' },
];

const TYPE_LABEL: Record<ExerciseType, string> = { strength: 'Strength', cardio: 'Cardio', timed: 'Timed', mobility: 'Mobility' };

// The exercise library: search, filters, paging. Drag a row into a day, or tap + to add it to the end of the day.
export function LibraryPanel({
  initialRows,
  initialTotal,
  canAdd,
  replacingName,
  onAdd,
  onCancelReplace,
  searchRef,
}: {
  initialRows: LibraryExercise[];
  initialTotal: number;
  canAdd: boolean;
  replacingName: string | null;
  onAdd: (exercise: LibraryExercise) => void;
  onCancelReplace: () => void;
  searchRef: RefObject<HTMLInputElement | null>;
}) {
  const t = useT();
  const [rows, setRows] = useState(initialRows);
  const [total, setTotal] = useState(initialTotal);
  const [query, setQuery] = useState('');
  const [type, setType] = useState<'all' | ExerciseType>('all');
  const [muscle, setMuscle] = useState('all');
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const newRef = useRef<HTMLDialogElement>(null);

  function run(nextQuery: string, nextType: string, nextMuscle: string, offset: number) {
    startTransition(async () => {
      try {
        const result = await searchExerciseLibrary({ query: nextQuery, type: nextType, muscle: nextMuscle, offset });
        setError(null);
        setRows((current) => (offset === 0 ? result.rows : [...current, ...result.rows]));
        setTotal(result.total);
      } catch {
        setError('The library could not load. Try again.');
      }
    });
  }

  function onQueryChange(value: string) {
    setQuery(value);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => run(value, type, muscle, 0), 250);
  }

  function onType(next: 'all' | ExerciseType) {
    setType(next);
    run(query, next, muscle, 0);
  }

  function onMuscle(next: string) {
    setMuscle(next);
    run(query, type, next, 0);
  }

  function onCreated(exercise: LibraryExercise) {
    setRows((current) => [exercise, ...current]);
    setTotal((count) => count + 1);
  }

  return (
    <section className="flex h-full flex-col gap-3" aria-labelledby="library-title">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="library-title" className="text-lg font-semibold text-neutral-900">
          {t('Exercise library')}
        </h2>
        <span className="text-sm text-neutral-700">{t('{0} exercises', total)}</span>
      </div>

      <button
        type="button"
        onClick={() => newRef.current?.showModal()}
        className="inline-flex min-h-11 items-center justify-center rounded-md border border-neutral-400 bg-white px-3 text-sm font-medium text-neutral-900 hover:bg-neutral-100"
      >
        {t('+ New exercise')}
      </button>

      <div className="space-y-2">
        <label htmlFor="library-search" className="block text-sm font-medium text-neutral-800">
          {t('Search exercises')}
        </label>
        <input
          id="library-search"
          ref={searchRef}
          type="search"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder={t('Search by name')}
          className="block w-full min-h-11 rounded-md border border-neutral-300 bg-white px-3 text-base text-neutral-900"
        />
        <p className="text-sm text-neutral-700">{t('Drag an exercise into the day, or tap + to add.')}</p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label={t('Exercise type')} className="flex flex-wrap gap-1">
          {TYPE_FILTERS.map((filter) => (
            <button
              key={filter.value}
              type="button"
              aria-pressed={type === filter.value}
              onClick={() => onType(filter.value)}
              className={`min-h-9 rounded-full border px-3 text-sm ${
                type === filter.value ? 'border-primary bg-primary-soft text-primary' : 'border-neutral-300 bg-white text-neutral-800'
              }`}
            >
              {t(filter.label)}
            </button>
          ))}
        </div>
        <label className="sr-only" htmlFor="library-muscle">
          {t('Muscle group')}
        </label>
        <select
          id="library-muscle"
          value={muscle}
          onChange={(event) => onMuscle(event.target.value)}
          className="min-h-9 rounded-md border border-neutral-300 bg-white px-2 text-sm"
        >
          <option value="all">{t('All muscles')}</option>
          {MUSCLE_GROUPS.map((group) => (
            <option key={group} value={group}>
              {t(group)}
            </option>
          ))}
        </select>
      </div>

      {replacingName ? (
        <p className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {t('Choose an exercise to replace {0}.', t(replacingName))}
          <button type="button" onClick={onCancelReplace} className="min-h-9 underline">
            {t('Cancel')}
          </button>
        </p>
      ) : null}
      {!canAdd ? <p className="rounded-md bg-neutral-100 px-3 py-2 text-sm text-neutral-800">{t(SWITCH_TO_WORKOUT_TEXT)}</p> : null}
      {error ? (
        <p role="alert" className="text-sm text-red-700">
          {t(error)}
        </p>
      ) : null}

      <ul className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1" aria-busy={isPending}>
        {rows.length === 0 ? <li className="text-sm text-neutral-700">{t('No exercises match. Try another search.')}</li> : null}
        {rows.map((exercise) => (
          <LibraryRow key={exercise.id} exercise={exercise} canAdd={canAdd} onAdd={onAdd} />
        ))}
      </ul>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-neutral-200 pt-3 text-sm text-neutral-700">
        <span>
          {t('Showing {0} of {1} · search to narrow', rows.length, total)}
        </span>
        {rows.length < total ? (
          <button
            type="button"
            disabled={isPending}
            onClick={() => run(query, type, muscle, rows.length)}
            className="min-h-9 rounded-md border border-neutral-400 bg-white px-3 font-medium text-neutral-900 disabled:opacity-60"
          >
            {isPending ? t('Loading...') : t('Load {0} more', Math.min(LIBRARY_PAGE, total - rows.length))}
          </button>
        ) : null}
      </div>

      <NewExerciseDialog dialogRef={newRef} onCreated={onCreated} />
    </section>
  );
}

function LibraryRow({ exercise, canAdd, onAdd }: { exercise: LibraryExercise; canAdd: boolean; onAdd: (exercise: LibraryExercise) => void }) {
  const t = useT();
  const [details, setDetails] = useState(false);
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `lib:${exercise.id}`,
    data: { exercise },
    disabled: !canAdd,
  });

  return (
    <li
      ref={setNodeRef}
      className={`rounded-lg border border-neutral-200 bg-white p-3 shadow-sm ${isDragging ? 'opacity-50' : ''}`}
    >
      <div className="flex items-start gap-3">
        <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-md bg-primary-soft">
          {exercise.thumbnail_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={exercise.thumbnail_url} alt="" className="h-full w-full object-cover" />
          ) : (
            <span aria-hidden="true" className="flex h-full w-full items-center justify-center text-lg font-semibold text-primary">
              {exercise.name.charAt(0)}
            </span>
          )}
          {exercise.video_url ? (
            <span aria-hidden="true" className="absolute inset-0 flex items-center justify-center bg-ink/55 text-white">
              ▶
            </span>
          ) : null}
        </div>
        <div className="min-w-0 flex-1 space-y-1">
          <p className="font-medium text-neutral-900">{exercise.name}</p>
          <p className="flex flex-wrap gap-1 text-xs text-neutral-700">
            <span className="rounded bg-neutral-100 px-1.5 py-0.5">{t(TYPE_LABEL[exercise.type])}</span>
            <span className="rounded bg-neutral-100 px-1.5 py-0.5">{t(exercise.muscle_group)}</span>
          </p>
          <p className="truncate text-sm text-neutral-700">{exercise.description ?? t.maybe(exercise.equipment) ?? ''}</p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            aria-label={t('{0} details for {1}', details ? t('Hide') : t('Show'), exercise.name)}
            aria-expanded={details}
            onClick={() => setDetails((value) => !value)}
            className="flex h-11 w-11 items-center justify-center rounded-md border border-neutral-300 bg-white text-neutral-900"
          >
            ⓘ
          </button>
          {canAdd ? (
            <button
              type="button"
              {...attributes}
              {...listeners}
              aria-label={t('Drag {0} into the day', exercise.name)}
              className="flex h-11 w-8 cursor-grab items-center justify-center rounded-md text-neutral-500 hover:bg-neutral-100"
            >
              ⠿
            </button>
          ) : null}
          <button
            type="button"
            aria-label={t('Add {0} to the day', exercise.name)}
            disabled={!canAdd}
            onClick={() => onAdd(exercise)}
            className="flex h-11 w-11 items-center justify-center rounded-md bg-primary text-xl font-semibold text-white disabled:opacity-50"
          >
            +
          </button>
        </div>
      </div>
      {details ? (
        <div className="mt-3 space-y-2 border-t border-neutral-200 pt-3 text-sm text-neutral-800">
          {exercise.description ? <p>{exercise.description}</p> : <p className="text-neutral-600">{t('No description yet.')}</p>}
          {exercise.equipment ? <p>{t('Equipment: {0}', t(exercise.equipment))}</p> : null}
          {exercise.video_url ? (
            <a href={exercise.video_url} target="_blank" rel="noopener noreferrer" className="text-primary underline">
              {t('Watch the video')}
            </a>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}
