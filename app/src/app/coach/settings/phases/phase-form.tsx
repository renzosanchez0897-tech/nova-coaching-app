'use client';

import { useActionState } from 'react';
import { savePhaseDetails } from '@/app/_actions/workspace';
import { Field } from '@/components/field';
import { FormMessages } from '@/components/form-messages';
import { SubmitButton } from '@/components/submit-button';
import { cardClass, inputClass } from '@/components/styles';
import { useT } from '#language';

export type PhaseRow = { id: string; name: string; description: string | null; color: string };

// One phase's name, description and colour.
export function PhaseForm({ phase }: { phase: PhaseRow }) {
  const t = useT();
  const [state, formAction] = useActionState(savePhaseDetails, null);
  const id = phase.id;
  return (
    <form action={formAction} className={`${cardClass} grid gap-4 sm:grid-cols-[1fr_2fr_auto] sm:items-end`} noValidate>
      <input type="hidden" name="phaseId" value={id} />
      <Field id={`phase-name-${id}`} label={t('Name')}>
        <input id={`phase-name-${id}`} name="name" type="text" required maxLength={40} defaultValue={phase.name} className={inputClass} />
      </Field>
      <Field id={`phase-description-${id}`} label={t('Description (optional)')}>
        <input
          id={`phase-description-${id}`}
          name="description"
          type="text"
          maxLength={300}
          defaultValue={phase.description ?? ''}
          className={inputClass}
        />
      </Field>
      <Field id={`phase-color-${id}`} label={t('Colour')}>
        <input id={`phase-color-${id}`} name="color" type="color" defaultValue={phase.color} className="h-11 w-16 rounded-md border border-line" />
      </Field>
      <div className="sm:col-span-3 space-y-3">
        <FormMessages state={state} />
        <SubmitButton label={t('Save phase')} pendingLabel={t('Saving...')} />
      </div>
    </form>
  );
}
