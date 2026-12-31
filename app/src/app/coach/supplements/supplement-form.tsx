'use client';

import { useActionState } from 'react';
import { Field } from '@/components/field';
import { FormMessages } from '@/components/form-messages';
import { SubmitButton } from '@/components/submit-button';
import { inputClass } from '@/components/styles';
import type { FormState } from '@/lib/form-state';
import { useT } from '#language';

// Adds a supplement to the library. The server action is passed in.
export function SupplementForm({ action }: { action: (state: FormState, formData: FormData) => Promise<FormState> }) {
  const t = useT();
  const [state, formAction] = useActionState(action, null);
  const values = state?.values;
  return (
    <form action={formAction} className="space-y-4" noValidate>
      <Field id="supplement-name" label={t('Name')} error={state?.fieldErrors?.name}>
        <input id="supplement-name" name="name" type="text" maxLength={80} defaultValue={values?.name ?? ''} className={inputClass} />
      </Field>
      <Field id="supplement-dose" label={t('Default dose (optional)')} error={state?.fieldErrors?.defaultDose}>
        <input id="supplement-dose" name="defaultDose" type="text" maxLength={80} defaultValue={values?.defaultDose ?? ''} className={inputClass} />
      </Field>
      <Field id="supplement-notes" label={t('Notes (only coaches see these)')} error={state?.fieldErrors?.notes}>
        <textarea id="supplement-notes" name="notes" rows={3} maxLength={500} defaultValue={values?.notes ?? ''} className={inputClass} />
      </Field>
      <FormMessages state={state} />
      <SubmitButton label={t('Add supplement')} pendingLabel={t('Adding...')} />
    </form>
  );
}
