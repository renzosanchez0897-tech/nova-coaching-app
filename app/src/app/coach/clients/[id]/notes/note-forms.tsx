'use client';

import { useActionState } from 'react';
import { addNote, saveNoteSettings } from '@/app/_actions/workspace';
import { Field } from '@/components/field';
import { FormMessages } from '@/components/form-messages';
import { SubmitButton } from '@/components/submit-button';
import { cardClass, inputClass } from '@/components/styles';
import type { NoteRecord } from '@/lib/clients/workspace';
import { useT } from '#language';

// A new coach note, with its tags and an optional pin.
export function AddNoteForm({ clientId }: { clientId: string }) {
  const t = useT();
  const [state, formAction] = useActionState(addNote, null);
  return (
    <form action={formAction} className={`${cardClass} space-y-4`} noValidate>
      <input type="hidden" name="clientId" value={clientId} />
      <Field id="note-body" label={t('Note')}>
        <textarea
          id="note-body"
          name="body"
          required
          maxLength={5000}
          rows={4}
          defaultValue={state?.values?.body ?? ''}
          className={inputClass}
        />
      </Field>
      <Field id="note-tags" label={t('Tags (optional, separated by commas)')}>
        <input id="note-tags" name="tags" type="text" defaultValue={state?.values?.tags ?? ''} className={inputClass} />
      </Field>
      <label className="flex min-h-11 items-center gap-2 text-sm text-neutral-900">
        <input type="checkbox" name="pinned" className="size-4" />
        {t('Pin to the top')}
      </label>
      <FormMessages state={state} />
      <SubmitButton label={t('Add note')} pendingLabel={t('Adding...')} />
    </form>
  );
}

// The pin and the tags of a note that is already written.
export function NoteSettingsForm({ clientId, note }: { clientId: string; note: NoteRecord }) {
  const t = useT();
  const [state, formAction] = useActionState(saveNoteSettings, null);
  return (
    <form action={formAction} className="space-y-3 border-t border-neutral-200 pt-3" noValidate>
      <input type="hidden" name="clientId" value={clientId} />
      <input type="hidden" name="noteId" value={note.id} />
      <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
        <Field id={`note-tags-${note.id}`} label={t('Tags')}>
          <input
            id={`note-tags-${note.id}`}
            name="tags"
            type="text"
            defaultValue={state?.values?.tags ?? note.tags.join(', ')}
            className={inputClass}
          />
        </Field>
        <label className="flex min-h-11 items-center gap-2 text-sm text-neutral-900">
          <input type="checkbox" name="pinned" defaultChecked={note.pinned} className="size-4" />
          {t('Pinned')}
        </label>
      </div>
      <FormMessages state={state} />
      <SubmitButton label={t('Save')} pendingLabel={t('Saving...')} />
    </form>
  );
}
