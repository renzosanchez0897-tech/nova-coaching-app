'use client';

import { useActionState } from 'react';
import { Field } from '@/components/field';
import { FormMessages } from '@/components/form-messages';
import { SubmitButton } from '@/components/submit-button';
import { inputClass } from '@/components/styles';
import type { FormState } from '@/lib/form-state';
import { useT } from '#language';

// Adds a habit to the library. The server action is passed in.
export function HabitForm({ action }: { action: (state: FormState, formData: FormData) => Promise<FormState> }) {
  const t = useT();
  const [state, formAction] = useActionState(action, null);
  const values = state?.values;
  return (
    <form action={formAction} className="space-y-4" noValidate>
      <Field id="habit-name" label={t('Name')} error={state?.fieldErrors?.name}>
        <input id="habit-name" name="name" type="text" maxLength={80} defaultValue={values?.name ?? ''} className={inputClass} />
      </Field>
      <Field id="habit-description" label={t('Description (optional)')} error={state?.fieldErrors?.description}>
        <textarea id="habit-description" name="description" rows={2} maxLength={300} defaultValue={values?.description ?? ''} className={inputClass} />
      </Field>
      <FormMessages state={state} />
      <SubmitButton label={t('Add habit')} pendingLabel={t('Adding...')} />
    </form>
  );
}
