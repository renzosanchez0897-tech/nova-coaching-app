'use client';

import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useRef, useState } from 'react';
import { FloatingMenu } from '@/components/ui/floating-menu';
import type { DayDraft } from '@/lib/workout-templates';
import { useT } from '#language';

// The days of the program as chips, in order. Drag a chip to reorder it. × deletes the day; ⋯ renames or copies it.
export function DayChips({
  days,
  selectedKey,
  onSelect,
  onAdd,
  onDelete,
  onDuplicate,
  onRename,
}: {
  days: DayDraft[];
  selectedKey: string;
  onSelect: (key: string) => void;
  onAdd: () => void;
  onDelete: (key: string) => void;
  onDuplicate: (key: string) => void;
  onRename: (key: string) => void;
}) {
  const t = useT();
  return (
    <div role="tablist" aria-label={t('Program days')} className="flex flex-wrap items-center gap-2">
      {days.map((day, index) => (
        <DayChip
          key={day.key}
          day={day}
          index={index}
          selected={day.key === selectedKey}
          canDelete={days.length > 1}
          onSelect={() => onSelect(day.key)}
          onDelete={() => onDelete(day.key)}
          onDuplicate={() => onDuplicate(day.key)}
          onRename={() => onRename(day.key)}
        />
      ))}
      <button
        type="button"
        onClick={onAdd}
        className="inline-flex min-h-11 items-center rounded-full border border-dashed border-neutral-400 bg-white px-4 text-sm font-medium text-neutral-900 hover:bg-neutral-100"
      >
        {t('+ Add day')}
      </button>
    </div>
  );
}

function DayChip({
  day,
  index,
  selected,
  canDelete,
  onSelect,
  onDelete,
  onDuplicate,
  onRename,
}: {
  day: DayDraft;
  index: number;
  selected: boolean;
  canDelete: boolean;
  onSelect: () => void;
  onDelete: () => void;
  onDuplicate: () => void;
  onRename: () => void;
}) {
  const t = useT();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: `day:${day.key}` });
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const label = day.name.trim() === '' ? t('Day {0}', index + 1) : day.name;

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`inline-flex items-center rounded-full border text-sm ${
        selected ? 'border-primary bg-primary-soft text-primary' : 'border-neutral-300 bg-white text-neutral-900'
      } ${isDragging ? 'opacity-60' : ''}`}
    >
      <button
        {...attributes}
        {...listeners}
        type="button"
        role="tab"
        aria-selected={selected}
        onClick={onSelect}
        className="min-h-11 cursor-grab px-3 font-medium"
      >
        {label}
        {day.kind === 'rest' ? <span className="ml-1 font-normal text-neutral-700">{t('(rest)')}</span> : null}
      </button>
      <button
        ref={menuButton}
        type="button"
        aria-label={t('More for {0}', label)}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        onClick={() => setMenuOpen((value) => !value)}
        className="min-h-11 px-1 text-neutral-700"
      >
        ⋯
      </button>
      <button
        type="button"
        aria-label={t('Delete {0}', label)}
        disabled={!canDelete}
        onClick={onDelete}
        className="min-h-11 px-2 text-neutral-700 disabled:opacity-40"
      >
        ×
      </button>
      <FloatingMenu open={menuOpen} onClose={() => setMenuOpen(false)} anchorRef={menuButton} label={t('Actions for {0}', label)} align="start" className="w-40 py-1">
        <button type="button" role="menuitem" className="block min-h-10 w-full px-3 text-left text-sm hover:bg-neutral-100" onClick={() => { setMenuOpen(false); onRename(); }}>
          {t('Rename')}
        </button>
        <button type="button" role="menuitem" className="block min-h-10 w-full px-3 text-left text-sm hover:bg-neutral-100" onClick={() => { setMenuOpen(false); onDuplicate(); }}>
          {t('Duplicate day')}
        </button>
      </FloatingMenu>
    </div>
  );
}
