'use client';

import { useActionState } from 'react';
import { submitPrivacyRequest } from '../_actions/privacy-center';
import { FormMessages } from '@/components/form-messages';
import { SubmitButton } from '@/components/submit-button';
import type { FormState } from '@/lib/form-state';
import { useT } from '#language';

// Asks for the account to be deleted. Nothing is deleted here: the coach receives the request and acts on it.
export function DeletionRequestForm() {
  const t = useT();
  const [state, formAction] = useActionState<FormState, FormData>(submitPrivacyRequest, null);
  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="kind" value="deletion" />
      <SubmitButton label={t('Request account deletion')} pendingLabel={t('Sending...')} variant="secondary" />
      <FormMessages state={state} />
    </form>
  );
}
