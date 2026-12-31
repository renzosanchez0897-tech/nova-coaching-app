'use client';

import { useDroppable } from '@dnd-kit/core';
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { Fragment, type RefObject } from 'react';
import { Field } from '@/components/field';
import { inputClass, secondaryButtonClass } from '@/components/styles';
import { GroupBar } from './group-bar';
import { ExerciseRow } from './exercise-row';
import {
  DAY_NAME_MAX,
  DAY_NOTES_MAX,
  REST_DAY_TEXT,
  rowLabel,
  type DayDraft,
  type ExerciseDraft,
} from '@/lib/workout-templates';
import { useT } from '#language';

// The selected day: its name and kind, its exercises in order (with groups), and its notes.
export function DayEditor({
  day,
  dayIndex,
  dayError,
  exerciseErrors,
  checked,
  expanded,
  nameRef,
  canEdit,
  onRename,
  onKind,
  onNotes,
  onToggleChecked,
  onToggleExpanded,
  onChangeExercise,
  onMove,
  onDuplicate,
  onReplace,
  onDelete,
  onCreateGroup,
  onUngroup,
  onAddExercise,
}: {
  day: DayDraft;
  dayIndex: number;
  dayError?: string;
  exerciseErrors: Record<string, string>;
  checked: Set<string>;
  expanded: Set<string>;
  nameRef: RefObject<HTMLInputElement | null>;
  canEdit: boolean;
  onRename: (name: string) => void;
  onKind: (kind: 'workout' | 'rest') => void;
  onNotes: (notes: string) => void;
  onToggleChecked: (key: string) => void;
  onToggleExpanded: (key: string) => void;
  onChangeExercise: (key: string, patch: Partial<ExerciseDraft>) => void;
  onMove: (key: string, delta: -1 | 1) => void;
  onDuplicate: (key: string) => void;
  onReplace: (key: string) => void;
  onDelete: (key: string) => void;
  onCreateGroup: (label: string, rounds: number) => void;
  onUngroup: (groupKey: string) => void;
  onAddExercise: () => void;
}) {
  const t = useT();
  const { setNodeRef: setDropRef, isOver } = useDroppable({ id: 'drop:list' });
  const usedGroups = day.groups.filter((group) => day.exercises.some((exercise) => exercise.groupKey === group.key));
  const selectedCount = checked.size;

  // The label of each row inside its group (A1, A2…), and the header that opens each group.
  const rowLabels = new Map<string, string>();
  const headers = new Map<string, { groupKey: string; label: string; rounds: string; letterIndex: number }>();
  usedGroups.forEach((group, groupIndex) => {
    const members = day.exercises.filter((exercise) => exercise.groupKey === group.key);
    members.forEach((exercise, position) => rowLabels.set(exercise.key, rowLabel(groupIndex, position)));
    if (members[0]) headers.set(members[0].key, { groupKey: group.key, label: t(group.label), rounds: group.rounds, letterIndex: groupIndex });
  });

  if (day.kind === 'rest') {
    return (
      <section className="space-y-4" aria-labelledby="day-editor-title">
        <DayFields
          day={day}
          dayIndex={dayIndex}
          dayError={dayError}
          nameRef={nameRef}
          onRename={onRename}
          onKind={onKind}
          onNotes={onNotes}
        />
        <p className="rounded-lg bg-neutral-100 p-4 text-neutral-900">{t(REST_DAY_TEXT)}</p>
      </section>
    );
  }

  return (
    <section className="space-y-4" aria-labelledby="day-editor-title">
      <DayFields day={day} dayIndex={dayIndex} dayError={dayError} nameRef={nameRef} onRename={onRename} onKind={onKind} onNotes={onNotes} />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="exercises-title" className="text-base font-semibold text-neutral-900">
          {t('Exercises')}
        </h3>
        <button type="button" onClick={onAddExercise} disabled={!canEdit} className={secondaryButtonClass}>
          {t('+ Add exercise')}
        </button>
      </div>

      <GroupBar selected={selectedCount} onCreate={onCreateGroup} />

      <div
        ref={setDropRef}
        className={`rounded-lg border-2 border-dashed p-2 ${isOver ? 'border-primary bg-primary-soft' : 'border-transparent'}`}
      >
        <SortableContext items={day.exercises.map((exercise) => `ex:${exercise.key}`)} strategy={verticalListSortingStrategy}>
          <ul className="space-y-2" aria-labelledby="exercises-title">
            {day.exercises.length === 0 ? (
              <li className="rounded-lg border border-dashed border-neutral-300 p-6 text-center text-sm text-neutral-700">
                {t('No exercises yet. Drag one from the library, or tap + to add it.')}
              </li>
            ) : null}
            {day.exercises.map((exercise, index) => {
              const header = headers.get(exercise.key);
              const group = usedGroups.find((item) => item.key === exercise.groupKey);
              return (
                <Fragment key={exercise.key}>
                  {header ? (
                    <li className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-accent-soft px-3 py-2 text-sm text-neutral-900">
                      <span>
                        <span className="font-medium">{t(header.label)}</span> · {header.rounds} {Number(header.rounds) === 1 ? t('round') : t('rounds')}
                      </span>
                      <button type="button" onClick={() => onUngroup(header.groupKey)} className="min-h-9 rounded px-2 underline">
                        {t('Ungroup')}
                      </button>
                    </li>
                  ) : null}
                  <ExerciseRow
                    exercise={exercise}
                    number={index + 1}
                    label={rowLabels.get(exercise.key) ?? null}
                    grouped={group !== undefined}
                    checked={checked.has(exercise.key)}
                    expanded={expanded.has(exercise.key)}
                    error={exerciseErrors[exercise.key]}
                    canMoveUp={index > 0}
                    canMoveDown={index < day.exercises.length - 1}
                    onToggleChecked={() => onToggleChecked(exercise.key)}
                    onToggleExpanded={() => onToggleExpanded(exercise.key)}
                    onChange={(patch) => onChangeExercise(exercise.key, patch)}
                    onMove={(delta) => onMove(exercise.key, delta)}
                    onDuplicate={() => onDuplicate(exercise.key)}
                    onReplace={() => onReplace(exercise.key)}
                    onDelete={() => onDelete(exercise.key)}
                  />
                </Fragment>
              );
            })}
          </ul>
        </SortableContext>
      </div>

      <p className="text-sm text-neutral-700">{t('Tick two or more exercises to group them. Grouped rows show A1, A2 and so on.')}</p>
    </section>
  );
}

function DayFields({
  day,
  dayIndex,
  dayError,
  nameRef,
  onRename,
  onKind,
  onNotes,
}: {
  day: DayDraft;
  dayIndex: number;
  dayError?: string;
  nameRef: RefObject<HTMLInputElement | null>;
  onRename: (name: string) => void;
  onKind: (kind: 'workout' | 'rest') => void;
  onNotes: (notes: string) => void;
}) {
  const t = useT();
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end">
        <Field id={`day-name-${day.key}`} label={t('Day name')} error={dayError}>
          <input
            ref={nameRef}
            id={`day-name-${day.key}`}
            type="text"
            maxLength={DAY_NAME_MAX}
            value={day.name}
            placeholder={t('Day {0}', dayIndex + 1)}
            onChange={(event) => onRename(event.target.value)}
            className={inputClass}
          />
        </Field>
        <div role="group" aria-label={t('Day type')} className="inline-flex rounded-md border border-neutral-300 p-0.5">
          {(['workout', 'rest'] as const).map((kind) => (
            <button
              key={kind}
              type="button"
              aria-pressed={day.kind === kind}
              onClick={() => onKind(kind)}
              className={`min-h-11 rounded px-4 text-sm font-medium ${day.kind === kind ? 'bg-primary text-white' : 'text-neutral-800'}`}
            >
              {kind === 'workout' ? t('Workout') : t('Rest')}
            </button>
          ))}
        </div>
      </div>
      <Field id={`day-notes-${day.key}`} label={t('Day notes')} hint={t('Shown to the client on this day. Up to {0} characters.', DAY_NOTES_MAX)}>
        <textarea
          id={`day-notes-${day.key}`}
          rows={2}
          maxLength={DAY_NOTES_MAX}
          value={day.notes}
          placeholder={t('Warm-up, cues, loading notes…')}
          onChange={(event) => onNotes(event.target.value)}
          className={inputClass}
        />
      </Field>
    </div>
  );
}
