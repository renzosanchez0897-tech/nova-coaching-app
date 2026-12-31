'use client';

import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { arrayMove, horizontalListSortingStrategy, SortableContext, sortableKeyboardCoordinates } from '@dnd-kit/sortable';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import { saveWorkoutTemplate } from '@/app/_actions/workout-templates';
import { Field } from '@/components/field';
import { buttonClass, cardClass, inputClass, secondaryButtonClass } from '@/components/styles';
import type { LibraryExercise } from '@/lib/workout-templates';
import {
  newDayDraft,
  newExerciseDraft,
  TEMPLATE_NAME_MAX,
  TEMPLATE_NOTES_MAX,
  trackFor,
  validateTemplate,
  type DayDraft,
  type ExerciseDraft,
  type TemplateDraft,
  type TemplateErrors,
} from '@/lib/workout-templates';
import { DayChips } from './day-chips';
import { DayEditor } from './day-editor';
import { LibraryPanel } from './library-panel';
import { WeeklySets } from './weekly-sets';
import { useT } from '#language';

// Keys for the browser only. Rows that come from the database keep their ids, so a key is never shown.
function newKey(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
}

function copyExercise(exercise: ExerciseDraft, groupKey: string): ExerciseDraft {
  return { ...exercise, key: newKey('ex'), groupKey };
}

export function TemplateBuilder({
  templateId,
  initialDraft,
  initialLibrary,
}: {
  templateId: string | null;
  initialDraft: TemplateDraft;
  initialLibrary: { rows: LibraryExercise[]; total: number };
}) {
  const t = useT();
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [draft, setDraft] = useState<TemplateDraft>(initialDraft);
  // The draft as it was last saved (or opened). Changes are the difference from this.
  const [savedSnapshot, setSavedSnapshot] = useState(() => JSON.stringify(initialDraft));
  const dirty = JSON.stringify(draft) !== savedSnapshot;

  const [selectedKey, setSelectedKey] = useState(initialDraft.days[0]?.key ?? '');
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [errors, setErrors] = useState<TemplateErrors | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [libraryOpen, setLibraryOpen] = useState(true);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [replacingKey, setReplacingKey] = useState<string | null>(null);
  const [confirmDay, setConfirmDay] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const lastAdded = useRef<string | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const selectedIndex = Math.max(0, draft.days.findIndex((day) => day.key === selectedKey));
  const selectedDay = draft.days[selectedIndex];

  // Warn before the page is left with changes that are not saved.
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  // A row added from the library is scrolled into view once it is on the page.
  useEffect(() => {
    if (!lastAdded.current) return;
    document.getElementById(`row-${lastAdded.current}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    lastAdded.current = null;
  }, [draft]);

  // The status line clears itself after a moment.
  useEffect(() => {
    if (!status) return;
    const timer = setTimeout(() => setStatus(''), 2500);
    return () => clearTimeout(timer);
  }, [status]);

  function updateDay(key: string, change: (day: DayDraft) => DayDraft) {
    setDraft((current) => ({ ...current, days: current.days.map((day) => (day.key === key ? change(day) : day)) }));
  }

  function updateSelected(change: (day: DayDraft) => DayDraft) {
    if (selectedDay) updateDay(selectedDay.key, change);
  }

  function toggle(set: Set<string>, key: string): Set<string> {
    const next = new Set(set);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    return next;
  }

  // Days.
  function addDay() {
    const key = newKey('day');
    setDraft((current) => ({ ...current, days: [...current.days, newDayDraft(key, current.days.length)] }));
    setSelectedKey(key);
    setChecked(new Set());
  }

  function deleteDay(key: string) {
    const day = draft.days.find((item) => item.key === key);
    if (!day || draft.days.length < 2) return;
    if (day.exercises.length > 0 && confirmDay !== key) {
      setConfirmDay(key);
      return;
    }
    const index = draft.days.findIndex((item) => item.key === key);
    const remaining = draft.days.filter((item) => item.key !== key);
    setDraft((current) => ({ ...current, days: current.days.filter((item) => item.key !== key) }));
    setConfirmDay(null);
    if (key === selectedKey) setSelectedKey(remaining[Math.max(0, index - 1)].key);
    setStatus(`${day.name || 'Day'} deleted`);
  }

  function duplicateDay(key: string) {
    const source = draft.days.find((day) => day.key === key);
    if (!source) return;
    const copyKey = newKey('day');
    const groupMap = new Map(source.groups.map((group) => [group.key, newKey('g')]));
    const copy: DayDraft = {
      ...source,
      key: copyKey,
      name: `${source.name} (copy)`.slice(0, 80),
      groups: source.groups.map((group) => ({ ...group, key: groupMap.get(group.key) ?? newKey('g') })),
      exercises: source.exercises.map((exercise) => copyExercise(exercise, groupMap.get(exercise.groupKey) ?? '')),
    };
    const index = draft.days.findIndex((day) => day.key === key);
    setDraft((current) => ({ ...current, days: [...current.days.slice(0, index + 1), copy, ...current.days.slice(index + 1)] }));
    setSelectedKey(copyKey);
    setChecked(new Set());
    setStatus('Day copied');
  }

  function renameDay(key: string) {
    setSelectedKey(key);
    setTimeout(() => nameRef.current?.focus(), 0);
  }

  // Exercises in the selected day.
  function addExercise(exercise: LibraryExercise, at?: number) {
    if (!selectedDay || selectedDay.kind !== 'workout') return;
    if (replacingKey) {
      replaceExercise(replacingKey, exercise);
      return;
    }
    const key = newKey('ex');
    const row = newExerciseDraft(key, exercise);
    updateSelected((day) => {
      const index = at === undefined ? day.exercises.length : Math.min(at, day.exercises.length);
      return { ...day, exercises: [...day.exercises.slice(0, index), row, ...day.exercises.slice(index)] };
    });
    setExpanded((set) => new Set(set).add(key));
    lastAdded.current = key;
    setStatus(`Added to ${selectedDay.name || 'this day'}`);
  }

  function replaceExercise(key: string, exercise: LibraryExercise) {
    updateSelected((day) => ({
      ...day,
      exercises: day.exercises.map((row) =>
        row.key === key
          ? { ...row, exerciseId: exercise.id, name: exercise.name, muscleGroup: exercise.muscle_group, exerciseType: exercise.type, track: trackFor(exercise.type), alternativeId: '', alternativeName: '' }
          : row,
      ),
    }));
    setReplacingKey(null);
    setStatus(`Replaced with ${exercise.name}`);
  }

  function changeExercise(key: string, patch: Partial<ExerciseDraft>) {
    updateSelected((day) => ({ ...day, exercises: day.exercises.map((row) => (row.key === key ? { ...row, ...patch } : row)) }));
  }

  function moveExercise(key: string, delta: -1 | 1) {
    updateSelected((day) => {
      const from = day.exercises.findIndex((row) => row.key === key);
      const to = from + delta;
      if (from < 0 || to < 0 || to >= day.exercises.length) return day;
      return { ...day, exercises: arrayMove(day.exercises, from, to) };
    });
  }

  function duplicateExercise(key: string) {
    updateSelected((day) => {
      const index = day.exercises.findIndex((row) => row.key === key);
      if (index < 0) return day;
      const copy = copyExercise(day.exercises[index], day.exercises[index].groupKey);
      return { ...day, exercises: [...day.exercises.slice(0, index + 1), copy, ...day.exercises.slice(index + 1)] };
    });
    setStatus('Exercise copied');
  }

  function deleteExercise(key: string) {
    updateSelected((day) => ({ ...day, exercises: day.exercises.filter((row) => row.key !== key) }));
    setChecked((set) => {
      const next = new Set(set);
      next.delete(key);
      return next;
    });
    if (replacingKey === key) setReplacingKey(null);
  }

  function createGroup(label: string, rounds: number) {
    const groupKey = newKey('g');
    const members = checked;
    updateSelected((day) => ({
      ...day,
      groups: [...day.groups, { key: groupKey, label, rounds: String(rounds) }],
      exercises: day.exercises.map((row) => (members.has(row.key) ? { ...row, groupKey } : row)),
    }));
    setChecked(new Set());
    setStatus(`${label} created`);
  }

  function ungroup(groupKey: string) {
    updateSelected((day) => ({
      ...day,
      groups: day.groups.filter((group) => group.key !== groupKey),
      exercises: day.exercises.map((row) => (row.groupKey === groupKey ? { ...row, groupKey: '' } : row)),
    }));
  }

  function setKind(kind: 'workout' | 'rest') {
    updateSelected((day) => ({ ...day, kind }));
    if (kind === 'rest') setChecked(new Set());
  }

  // Drag and drop: days reorder among the chips; exercises reorder inside the day; a library row dropped on the day
  // (or on a row) is added at that place.
  function onDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over) return;
    const activeId = String(active.id);
    const overId = String(over.id);

    if (activeId.startsWith('day:') && overId.startsWith('day:') && activeId !== overId) {
      setDraft((current) => {
        const from = current.days.findIndex((day) => `day:${day.key}` === activeId);
        const to = current.days.findIndex((day) => `day:${day.key}` === overId);
        return from < 0 || to < 0 ? current : { ...current, days: arrayMove(current.days, from, to) };
      });
      return;
    }

    if (!selectedDay) return;
    if (activeId.startsWith('ex:') && overId.startsWith('ex:') && activeId !== overId) {
      const from = selectedDay.exercises.findIndex((row) => `ex:${row.key}` === activeId);
      const to = selectedDay.exercises.findIndex((row) => `ex:${row.key}` === overId);
      if (from >= 0 && to >= 0) updateSelected((day) => ({ ...day, exercises: arrayMove(day.exercises, from, to) }));
      return;
    }

    if (activeId.startsWith('lib:')) {
      const exercise = (active.data.current as { exercise?: LibraryExercise } | undefined)?.exercise;
      if (!exercise || selectedDay.kind !== 'workout') return;
      if (overId === 'drop:list') {
        addExercise(exercise);
      } else if (overId.startsWith('ex:')) {
        const index = selectedDay.exercises.findIndex((row) => `ex:${row.key}` === overId);
        addExercise(exercise, index < 0 ? undefined : index);
      }
    }
  }

  function addFromButton() {
    if (window.matchMedia('(min-width: 1024px)').matches) {
      setLibraryOpen(true);
      searchRef.current?.focus();
    } else {
      setSheetOpen(true);
    }
  }

  // Saving.
  function save() {
    const checkedDraft = validateTemplate(draft);
    if (!checkedDraft.ok) {
      setErrors(checkedDraft.errors);
      setSaveError(null);
      if (checkedDraft.firstDayKey) setSelectedKey(checkedDraft.firstDayKey);
      return;
    }
    setErrors(null);
    setSaveError(null);
    startTransition(async () => {
      const result = await saveWorkoutTemplate({ id: templateId, draft });
      if (!result.ok) {
        setErrors(result.errors ?? null);
        setSaveError(result.error ?? null);
        if (result.firstDayKey) setSelectedKey(result.firstDayKey);
        return;
      }
      setSavedSnapshot(JSON.stringify(draft));
      router.push(`/coach/workouts?saved=${result.id}`);
    });
  }

  function leave() {
    if (dirty) setLeaving(true);
    else router.push('/coach/workouts');
  }

  const replacingName = replacingKey ? (selectedDay?.exercises.find((row) => row.key === replacingKey)?.name ?? null) : null;
  const panelClass = [
    sheetOpen ? 'fixed inset-x-0 bottom-0 z-40 max-h-[80vh] overflow-y-auto rounded-t-xl bg-white p-4 shadow-2xl' : 'hidden',
    'lg:block',
    libraryOpen ? 'lg:sticky lg:top-4 lg:self-start lg:h-[calc(100vh-8rem)] lg:overflow-hidden' : 'lg:hidden',
  ].join(' ');

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
      <div className="space-y-6 pb-28">
        <header className="flex items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold text-neutral-900">{t('Build workout template')}</h1>
          <button type="button" aria-label={t('Close the builder')} onClick={leave} className={`${secondaryButtonClass} px-3`}>
            ×
          </button>
        </header>

        {leaving ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
            {t('You have changes that are not saved. Leave without saving?')}
            <span className="flex gap-2">
              <button type="button" onClick={() => router.push('/coach/workouts')} className={secondaryButtonClass}>
                {t('Leave')}
              </button>
              <button type="button" onClick={() => setLeaving(false)} className={buttonClass}>
                {t('Keep editing')}
              </button>
            </span>
          </div>
        ) : null}
        {saveError ? (
          <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">
            {t(saveError)}
          </p>
        ) : null}

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
          <div className="min-w-0 space-y-6">
            <section className={`${cardClass} space-y-4`} aria-label={t('Program')}>
              <Field id="template-name" label={t('Program name')} error={errors?.nameError}>
                <input
                  id="template-name"
                  type="text"
                  maxLength={TEMPLATE_NAME_MAX}
                  value={draft.name}
                  placeholder={t('e.g. Hypertrophy Phase 1')}
                  onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))}
                  className={inputClass}
                />
              </Field>
              <Field id="template-notes" label={t('Program notes')} hint={t('Shown to the client on every day of this program.')} error={errors?.notesError}>
                <textarea
                  id="template-notes"
                  rows={3}
                  maxLength={TEMPLATE_NOTES_MAX}
                  value={draft.notes}
                  placeholder={t('Warm-up, how to progress, what to expect')}
                  onChange={(event) => setDraft((current) => ({ ...current, notes: event.target.value }))}
                  className={inputClass}
                />
              </Field>
            </section>

            <section className="space-y-3" aria-labelledby="days-title">
              <h2 id="days-title" className="text-lg font-semibold text-neutral-900">
                {t('Days')}
              </h2>
              <SortableContext items={draft.days.map((day) => `day:${day.key}`)} strategy={horizontalListSortingStrategy}>
                <DayChips
                  days={draft.days}
                  selectedKey={selectedDay?.key ?? ''}
                  onSelect={(key) => {
                    setSelectedKey(key);
                    setChecked(new Set());
                    setReplacingKey(null);
                  }}
                  onAdd={addDay}
                  onDelete={deleteDay}
                  onDuplicate={duplicateDay}
                  onRename={renameDay}
                />
              </SortableContext>
              {errors?.formError ? <p className="text-sm text-red-700">{t(errors.formError)}</p> : null}
              {confirmDay ? (
                <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-amber-50 p-3 text-sm text-amber-900">
                  {t('This day has exercises. Delete it?')}
                  <span className="flex gap-2">
                    <button type="button" onClick={() => deleteDay(confirmDay)} className={secondaryButtonClass}>
                      {t('Delete day')}
                    </button>
                    <button type="button" onClick={() => setConfirmDay(null)} className={secondaryButtonClass}>
                      {t('Keep it')}
                    </button>
                  </span>
                </div>
              ) : null}
            </section>

            {selectedDay ? (
              <div className={`${cardClass} space-y-6`}>
                <DayEditor
                  day={selectedDay}
                  dayIndex={selectedIndex}
                  dayError={errors?.dayErrors[selectedDay.key]}
                  exerciseErrors={errors?.exerciseErrors ?? {}}
                  checked={checked}
                  expanded={expanded}
                  nameRef={nameRef}
                  canEdit={selectedDay.kind === 'workout'}
                  onRename={(name) => updateSelected((day) => ({ ...day, name }))}
                  onKind={setKind}
                  onNotes={(notes) => updateSelected((day) => ({ ...day, notes }))}
                  onToggleChecked={(key) => setChecked((set) => toggle(set, key))}
                  onToggleExpanded={(key) => setExpanded((set) => toggle(set, key))}
                  onChangeExercise={changeExercise}
                  onMove={moveExercise}
                  onDuplicate={duplicateExercise}
                  onReplace={(key) => setReplacingKey(key)}
                  onDelete={deleteExercise}
                  onCreateGroup={createGroup}
                  onUngroup={ungroup}
                  onAddExercise={addFromButton}
                />
              </div>
            ) : null}

            <WeeklySets days={draft.days} />
          </div>

          <div className={panelClass}>
            <div className="mb-3 flex items-center justify-between gap-2 lg:hidden">
              <span className="font-semibold text-neutral-900">{t('Add exercises')}</span>
              <button type="button" onClick={() => setSheetOpen(false)} className={secondaryButtonClass}>
                {t('Close')}
              </button>
            </div>
            <div className="mb-3 hidden items-center justify-end lg:flex">
              <button type="button" onClick={() => setLibraryOpen(false)} className={secondaryButtonClass}>
                {t('Hide library')}
              </button>
            </div>
            <LibraryPanel
              initialRows={initialLibrary.rows}
              initialTotal={initialLibrary.total}
              canAdd={selectedDay?.kind === 'workout'}
              replacingName={replacingName}
              onAdd={(exercise) => addExercise(exercise)}
              onCancelReplace={() => setReplacingKey(null)}
              searchRef={searchRef}
            />
          </div>
        </div>
        {!libraryOpen ? (
          <div className="hidden lg:block">
            <button type="button" onClick={() => setLibraryOpen(true)} className={secondaryButtonClass}>
              {t('Show exercise library')}
            </button>
          </div>
        ) : null}
      </div>

      <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 top-4 z-50 flex justify-center">
        {status ? <p className="rounded-full bg-neutral-900 px-4 py-2 text-sm text-white shadow-lg">{status}</p> : null}
      </div>

      <footer className="fixed inset-x-0 bottom-0 z-30 border-t border-neutral-200 bg-white px-4 py-3 md:left-60">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
          <p className="hidden text-sm text-neutral-700 sm:block">{dirty ? t('Unsaved changes') : t('All changes saved')}</p>
          <div className="ml-auto flex gap-2">
            <button type="button" onClick={leave} className={secondaryButtonClass}>
              {t('Cancel')}
            </button>
            <button type="button" onClick={save} disabled={isPending} className={buttonClass}>
              {isPending ? t('Saving...') : t('Save template')}
            </button>
          </div>
        </div>
      </footer>
    </DndContext>
  );
}
