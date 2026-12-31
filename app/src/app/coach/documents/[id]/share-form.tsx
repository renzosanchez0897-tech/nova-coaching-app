'use client';

import { useActionState } from 'react';
import { updateDocumentShares } from '@/app/_actions/documents';
import { FormMessages } from '@/components/form-messages';
import { SubmitButton } from '@/components/submit-button';
import { useT } from '#language';

export type ShareableClient = { id: string; name: string; shared: boolean };

// Checkboxes for each client of the account. The server sends only the changes to the share functions.
export function ShareDocumentForm({ documentId, clients }: { documentId: string; clients: ShareableClient[] }) {
  const t = useT();
  const [state, formAction] = useActionState(updateDocumentShares, null);
  if (clients.length === 0) return <p className="text-neutral-700">{t('No clients yet. Add a client first.')}</p>;
  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="documentId" value={documentId} />
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-neutral-800">{t('Shared with')}</legend>
        {clients.map((client) => (
          <label key={client.id} className="flex items-center gap-2 text-sm text-neutral-900">
            <input type="checkbox" name="clientId" value={client.id} defaultChecked={client.shared} />
            {client.name}
          </label>
        ))}
      </fieldset>
      <FormMessages state={state} />
      <SubmitButton label={t('Save sharing')} pendingLabel={t('Saving...')} variant="secondary" />
    </form>
  );
}
