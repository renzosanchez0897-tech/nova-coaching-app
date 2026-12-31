'use client';

import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useRef, useState } from 'react';
import { FloatingMenu } from '@/components/ui/floating-menu';
import { ExerciseSettings } from './exercise-settings';
import { exerciseSummary, type ExerciseDraft } from '@/lib/workout-templates';
import { useT } from '#language';

// One exercise in a day: tick it to group it, drag it to move it, expand it to set its details. The ⋯ menu has the
// same moves as the drag, for the keyboard.
export function ExerciseRow({
  exercise,
  number,
  label,
  grouped,
  checked,
  expanded,
  error,
  canMoveUp,
  canMoveDown,
  onToggleChecked,
  onToggleExpanded,
  onChange,
  onMove,
  onDuplicate,
  onReplace,
  onDelete,
}: {
  exercise: ExerciseDraft;
  number: number;
  label: string | null;
  grouped: boolean;
  checked: boolean;
  expanded: boolean;
  error?: string;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onToggleChecked: () => void;
  onToggleExpanded: () => void;
  onChange: (patch: Partial<ExerciseDraft>) => void;
  onMove: (delta: -1 | 1) => void;
  onDuplicate: () => void;
  onReplace: () => void;
  onDelete: () => void;
}) {
  const t = useT();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: `ex:${exercise.key}` });
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const rowId = `row-${exercise.key}`;

  return (
    <li
      ref={setNodeRef}
      id={rowId}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`rounded-lg border border-neutral-200 bg-white p-3 shadow-sm ${grouped ? 'border-l-4 border-l-turquoise' : ''} ${
        isDragging ? 'opacity-60' : ''
      }`}
    >
      <div className="flex items-start gap-2">
        <input
          type="checkbox"
          checked={checked}
          onChange={onToggleChecked}
          aria-label={t('Select {0} to group', exercise.name)}
          className="mt-3 h-5 w-5 shrink-0"
        />
        <button
          type="button"
          {...attributes}
          {...listeners}
          aria-label={t('Drag {0} to move it', exercise.name)}
          className="mt-1 flex h-11 w-7 shrink-0 cursor-grab items-center justify-center text-neutral-500"
        >
          ⠿
        </button>
        <span className="mt-3 w-7 shrink-0 text-sm font-semibold text-neutral-700" aria-hidden="true">
          {number}
        </span>
        <span aria-hidden="true" className="relative mt-1 h-11 w-11 shrink-0 overflow-hidden rounded-md bg-primary-soft">
          {exercise.thumbnailUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={exercise.thumbnailUrl} alt="" className="h-full w-full object-cover" />
          ) : (
            <span className="flex h-full w-full items-center justify-center font-semibold text-primary">{exercise.name.charAt(0)}</span>
          )}
        </span>
        <div className="min-w-0 flex-1 space-y-1">
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={`${rowId}-details`}
            onClick={onToggleExpanded}
            className="flex min-h-11 w-full items-start justify-between gap-2 text-left"
          >
            <span className="min-w-0">
              <span className="block font-medium text-neutral-900">
                {label ? <span className="mr-2 rounded bg-accent-soft px-1.5 py-0.5 text-xs text-neutral-900">{label}</span> : null}
                {exercise.name}
              </span>
              <span className="block text-sm text-neutral-700">{exerciseSummary(exercise, t)}</span>
              {exercise.askRpe ? <span className="block text-xs text-neutral-700">{t('Client rates each set (RPE)')}</span> : null}
              {exercise.alternativeId !== '' ? (
                <span className="block text-xs text-neutral-700">{t('Alternative: {0}', exercise.alternativeName || t('set'))}</span>
              ) : null}
            </span>
            <span aria-hidden="true" className="mt-1 shrink-0 text-neutral-700">
              {expanded ? '▴' : '▾'}
            </span>
          </button>
        </div>
        <div className="shrink-0">
          <button
            ref={menuButton}
            type="button"
            aria-label={t('More actions for {0}', exercise.name)}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((value) => !value)}
            className="flex h-11 w-11 items-center justify-center rounded-md text-xl text-neutral-800 hover:bg-neutral-100"
          >
            ⋯
          </button>
          <FloatingMenu open={menuOpen} onClose={() => setMenuOpen(false)} anchorRef={menuButton} label={t('Actions for {0}', exercise.name)} className="w-44 py-1">
            <MenuItem label={t('Duplicate')} onClick={() => { setMenuOpen(false); onDuplicate(); }} />
            <MenuItem label={t('Replace')} onClick={() => { setMenuOpen(false); onReplace(); }} />
            <MenuItem label={t('Move up')} disabled={!canMoveUp} onClick={() => { setMenuOpen(false); onMove(-1); }} />
            <MenuItem label={t('Move down')} disabled={!canMoveDown} onClick={() => { setMenuOpen(false); onMove(1); }} />
            <MenuItem label={t('Delete')} danger onClick={() => { setMenuOpen(false); onDelete(); }} />
          </FloatingMenu>
        </div>
      </div>

      {expanded ? (
        <div id={`${rowId}-details`} className="mt-3">
          <ExerciseSettings exercise={exercise} rowId={rowId} error={error} onChange={onChange} />
        </div>
      ) : error ? (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {t(error)}
        </p>
      ) : null}
    </li>
  );
}

function MenuItem({ label, onClick, disabled, danger }: { label: string; onClick: () => void; disabled?: boolean; danger?: boolean }) {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onClick}
      className={`block min-h-10 w-full px-3 text-left text-sm disabled:opacity-40 ${danger ? 'text-red-700' : 'text-neutral-900'} hover:bg-neutral-100`}
    >
      {label}
    </button>
  );
}
