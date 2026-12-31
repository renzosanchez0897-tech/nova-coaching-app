'use client';

import { useActionState } from 'react';
import { deleteClient } from '@/app/_actions/privacy';
import { Field } from '@/components/field';
import { FormMessages } from '@/components/form-messages';
import { SubmitButton } from '@/components/submit-button';
import { inputClass } from '@/components/styles';
import { useT } from '#language';

// The coach types the client's name to confirm. The server action checks it exactly before the delete RPC runs.
export function DeleteClientForm({ clientId, clientName }: { clientId: string; clientName: string }) {
  const t = useT();
  const [state, formAction] = useActionState(deleteClient, null);
  return (
    <form action={formAction} className="space-y-3" noValidate>
      <input type="hidden" name="clientId" value={clientId} />
      <Field
        id="confirm-name"
        label={t('Type "{0}" to confirm', clientName)}
        hint={t('The name must match exactly, including capitals.')}
        error={state?.fieldErrors?.confirmName}
      >
        <input id="confirm-name" name="confirmName" type="text" autoComplete="off" maxLength={80} className={inputClass} />
      </Field>
      <FormMessages state={state} />
      <SubmitButton label={t('Delete this client and their data')} pendingLabel={t('Deleting...')} variant="secondary" />
    </form>
  );
}
