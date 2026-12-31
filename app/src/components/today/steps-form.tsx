'use client';

import { useActionState } from 'react';
import { saveDailySteps } from '@/app/_actions/steps';
import { Field } from '@/components/field';
import { FormMessages } from '@/components/form-messages';
import { SubmitButton } from '@/components/submit-button';
import { inputClass } from '@/components/styles';
import { useT } from '#language';

// Saves one day's total. The total replaces the one already saved for that day.
export function StepsForm({ id, date, label, defaultValue }: { id: string; date: string; label: string; defaultValue: number | null }) {
  const t = useT();
  const [state, formAction] = useActionState(saveDailySteps, null);
  return (
    <form action={formAction} className="space-y-3" noValidate>
      <input type="hidden" name="date" value={date} />
      <Field id={id} label={label} error={state?.fieldErrors?.steps} hint={t('A whole number, from 0 to 100,000.')}>
        <input
          id={id}
          name="steps"
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          maxLength={6}
          defaultValue={state?.values?.steps ?? (defaultValue === null ? '' : String(defaultValue))}
          className={inputClass}
        />
      </Field>
      <FormMessages state={state} />
      <SubmitButton label={t('Save')} pendingLabel={t('Saving...')} variant="secondary" />
    </form>
  );
}
