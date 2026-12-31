'use client';

import { useActionState } from 'react';
import { saveInstructions } from '@/app/_actions/workspace';
import { Field } from '@/components/field';
import { FormMessages } from '@/components/form-messages';
import { SubmitButton } from '@/components/submit-button';
import { cardClass, inputClass } from '@/components/styles';
import { useT } from '#language';

// The instructions document the client sees in their app. An empty document clears it.
export function InstructionsForm({ clientId, body }: { clientId: string; body: string }) {
  const t = useT();
  const [state, formAction] = useActionState(saveInstructions, null);
  return (
    <form action={formAction} className={`${cardClass} space-y-4`} noValidate>
      <input type="hidden" name="clientId" value={clientId} />
      <Field id="instructions-body" label={t('Instructions for the client')}>
        <textarea
          id="instructions-body"
          name="body"
          rows={12}
          maxLength={20000}
          defaultValue={body}
          className={inputClass}
        />
      </Field>
      <FormMessages state={state} />
      <SubmitButton label={t('Save instructions')} pendingLabel={t('Saving...')} />
    </form>
  );
}
