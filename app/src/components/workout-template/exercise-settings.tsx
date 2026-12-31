'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { searchExerciseLibrary } from '@/app/_actions/workout-templates';
import { Field } from '@/components/field';
import { inputClass, secondaryButtonClass } from '@/components/styles';
import {
  INSTRUCTIONS_MAX,
  REPS_MAX,
  REST_MAX,
  SETS_LIMIT,
  SHORT_MAX,
  TEMPO_MAX,
  TRACKS,
  type ExerciseDraft,
  type LibraryExercise,
  type Track,
} from '@/lib/workout-templates';
import { useT } from '#language';

const TRACK_LABEL: Record<Track, string> = { strength: 'Strength', cardio: 'Cardio', timed: 'Timed' };

// The settings of one exercise in a day. The fields change with the track. Examples are placeholders, not values.
export function ExerciseSettings({
  exercise,
  rowId,
  error,
  onChange,
}: {
  exercise: ExerciseDraft;
  rowId: string;
  error?: string;
  onChange: (patch: Partial<ExerciseDraft>) => void;
}) {
  const t = useT();
  return (
    <div className="space-y-4 border-t border-neutral-200 pt-4">
      <div role="group" aria-label={t('Track for {0}', exercise.name)} className="inline-flex rounded-md border border-neutral-300 p-0.5">
        {TRACKS.map((track) => (
          <button
            key={track}
            type="button"
            aria-pressed={exercise.track === track}
            onClick={() => onChange({ track })}
            className={`min-h-9 rounded px-3 text-sm font-medium ${
              exercise.track === track ? 'bg-primary text-white' : 'text-neutral-800 hover:bg-neutral-100'
            }`}
          >
            {t(TRACK_LABEL[track])}
          </button>
        ))}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <NumberField id={`${rowId}-warmup`} label={t('Warm-up sets')} value={exercise.warmupSets} placeholder="0" max={SETS_LIMIT} onChange={(value) => onChange({ warmupSets: value })} />
        <NumberField id={`${rowId}-working`} label={t('Working sets')} value={exercise.workingSets} placeholder="4" max={SETS_LIMIT} onChange={(value) => onChange({ workingSets: value })} />
        {exercise.track === 'strength' ? (
          <TextField id={`${rowId}-reps`} label={t('Reps')} value={exercise.reps} placeholder="6-8" max={REPS_MAX} onChange={(value) => onChange({ reps: value })} />
        ) : (
          <TextField
            id={`${rowId}-distance`}
            label={exercise.track === 'cardio' ? t('Distance or time') : t('Time')}
            value={exercise.distanceOrTime}
            placeholder={exercise.track === 'cardio' ? t('20 min') : '45 s'}
            max={SHORT_MAX}
            onChange={(value) => onChange({ distanceOrTime: value })}
          />
        )}
        <TextField id={`${rowId}-intensity`} label={t('Intensity')} value={exercise.intensity} placeholder={t('RPE 8')} max={SHORT_MAX} onChange={(value) => onChange({ intensity: value })} />
        {exercise.track === 'strength' ? (
          <TextField id={`${rowId}-tempo`} label={t('Tempo')} value={exercise.tempo} placeholder="20X1" max={TEMPO_MAX} onChange={(value) => onChange({ tempo: value })} />
        ) : null}
        <TextField id={`${rowId}-rest`} label={t('Rest')} value={exercise.rest} placeholder="90s" max={REST_MAX} onChange={(value) => onChange({ rest: value })} />
      </div>
      {error ? (
        <p role="alert" className="text-sm text-red-700">
          {t(error)}
        </p>
      ) : null}

      <label className="flex min-h-11 items-start gap-3 text-sm text-neutral-900">
        <input
          type="checkbox"
          checked={exercise.askRpe}
          onChange={(event) => onChange({ askRpe: event.target.checked })}
          className="mt-1 h-5 w-5"
        />
        <span>
          {t('Ask for RPE')}
          <span className="block text-neutral-700">{t('The client rates each set from 1 to 10 when logging it.')}</span>
        </span>
      </label>

      <Field id={`${rowId}-instructions`} label={t('Instructions')} hint={t('Cues the client sees on this exercise.')}>
        <textarea
          id={`${rowId}-instructions`}
          rows={2}
          maxLength={INSTRUCTIONS_MAX}
          value={exercise.instructions}
          onChange={(event) => onChange({ instructions: event.target.value })}
          className={inputClass}
        />
      </Field>

      <AlternativePicker
        rowId={rowId}
        name={exercise.alternativeName}
        alternativeId={exercise.alternativeId}
        onChoose={(id, name) => onChange({ alternativeId: id, alternativeName: name })}
      />
    </div>
  );
}

function NumberField({
  id,
  label,
  value,
  placeholder,
  max,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  placeholder: string;
  max: number;
  onChange: (value: string) => void;
}) {
  const t = useT();
  return (
    <Field id={id} label={label} hint={t('Up to {0}.', max)}>
      <input
        id={id}
        type="text"
        inputMode="numeric"
        value={value}
        placeholder={t(placeholder)}
        onChange={(event) => onChange(event.target.value)}
        className={inputClass}
      />
    </Field>
  );
}

function TextField({
  id,
  label,
  value,
  placeholder,
  max,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  placeholder: string;
  max: number;
  onChange: (value: string) => void;
}) {
  const t = useT();
  return (
    <Field id={id} label={label}>
      <input
        id={id}
        type="text"
        maxLength={max}
        value={value}
        placeholder={t(placeholder)}
        onChange={(event) => onChange(event.target.value)}
        className={inputClass}
      />
    </Field>
  );
}

// Choose another exercise from the library, as a swap the client can use.
function AlternativePicker({
  rowId,
  name,
  alternativeId,
  onChoose,
}: {
  rowId: string;
  name: string;
  alternativeId: string;
  onChoose: (id: string, name: string) => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<LibraryExercise[]>([]);
  const [isPending, startTransition] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function search(value: string) {
    setQuery(value);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      startTransition(async () => {
        const found = await searchExerciseLibrary({ query: value, type: 'all', muscle: 'all', offset: 0 });
        setResults(found.rows.slice(0, 8));
      });
    }, 250);
  }

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium text-neutral-900">{t('Alternative')}</p>
      <p className="text-sm text-neutral-800">
        {alternativeId === '' ? t('No alternative set.') : t('The client can swap to {0}.', name || t('another exercise'))}
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" aria-expanded={open} aria-controls={`${rowId}-alt`} onClick={() => setOpen((value) => !value)} className={secondaryButtonClass}>
          {alternativeId === '' ? t('Choose an alternative') : t('Change alternative')}
        </button>
        {alternativeId !== '' ? (
          <button type="button" onClick={() => onChoose('', '')} className={secondaryButtonClass}>
            {t('Remove alternative')}
          </button>
        ) : null}
      </div>
      {open ? (
        <div id={`${rowId}-alt`} className="space-y-2 rounded-md border border-neutral-200 p-3">
          <label htmlFor={`${rowId}-alt-search`} className="block text-sm font-medium text-neutral-800">
            {t('Search the library')}
          </label>
          <input
            id={`${rowId}-alt-search`}
            type="search"
            value={query}
            onChange={(event) => search(event.target.value)}
            className={inputClass}
          />
          {isPending ? <p className="text-sm text-neutral-700">{t('Searching...')}</p> : null}
          <ul className="space-y-1">
            {results.map((exercise) => (
              <li key={exercise.id}>
                <button
                  type="button"
                  onClick={() => {
                    onChoose(exercise.id, exercise.name);
                    setOpen(false);
                  }}
                  className="flex min-h-11 w-full items-center justify-between rounded-md px-3 text-left text-sm text-neutral-900 hover:bg-neutral-100"
                >
                  {exercise.name}
                  <span className="text-neutral-700">{t(exercise.muscle_group)}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
