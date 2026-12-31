'use client';

import { useActionState } from 'react';
import { assignForm } from '@/app/_actions/forms';
import { FormMessages } from '@/components/form-messages';
import { SubmitButton } from '@/components/submit-button';
import { useT } from '#language';

export type AssignableClient = { id: string; name: string; assigned: boolean };

// Pick clients and assign this form. The server refuses clients of other accounts.
export function AssignFormForm({ formId, clients }: { formId: string; clients: AssignableClient[] }) {
  const t = useT();
  const [state, formAction] = useActionState(assignForm, null);
  if (clients.length === 0) return <p className="text-neutral-700">{t('No clients yet. Add a client first.')}</p>;
  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="formId" value={formId} />
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-neutral-800">{t('Clients')}</legend>
        {clients.map((client) => (
          <label key={client.id} className="flex items-center gap-2 text-sm text-neutral-900">
            <input type="checkbox" name="clientId" value={client.id} />
            {client.name}
            {client.assigned ? <span className="text-neutral-600">{t('(already assigned)')}</span> : null}
          </label>
        ))}
      </fieldset>
      <FormMessages state={state} />
      <SubmitButton label={t('Assign to the selected clients')} pendingLabel={t('Assigning...')} variant="secondary" />
    </form>
  );
}
