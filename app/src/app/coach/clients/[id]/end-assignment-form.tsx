'use client';

import { useActionState } from 'react';
import { Field } from '@/components/field';
import { FormMessages } from '@/components/form-messages';
import { SubmitButton } from '@/components/submit-button';
import { inputClass } from '@/components/styles';
import type { FormState } from '@/lib/form-state';
import { useT } from '#language';

// The "End on" form for one assignment. The server action is passed in: one for supplements, one for habits.
export function EndAssignmentForm({
  action,
  assignmentId,
  clientId,
  startsOn,
  endsOn,
}: {
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  assignmentId: string;
  clientId: string;
  startsOn: string;
  endsOn: string | null;
}) {
  const t = useT();
  const [state, formAction] = useActionState(action, null);
  const inputId = `end-on-${assignmentId}`;
  return (
    <form action={formAction} className="space-y-3" noValidate>
      <input type="hidden" name="assignmentId" value={assignmentId} />
      <input type="hidden" name="clientId" value={clientId} />
      <input type="hidden" name="startsOn" value={startsOn} />
      <Field id={inputId} label={t('End on')} hint={t('The last day it applies. It cannot be before the start date.')} error={state?.fieldErrors?.endsOn}>
        <input id={inputId} name="endsOn" type="date" min={startsOn} defaultValue={state?.values?.endsOn ?? endsOn ?? ''} className={inputClass} />
      </Field>
      <FormMessages state={state} />
      <SubmitButton label={t('Save end date')} pendingLabel={t('Saving...')} variant="secondary" />
    </form>
  );
}
