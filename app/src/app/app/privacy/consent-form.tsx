'use client';

import { useActionState } from 'react';
import { acceptConsent } from '@/app/_actions/privacy';
import { FormMessages } from '@/components/form-messages';
import { SubmitButton } from '@/components/submit-button';
import { useT } from '#language';

export function ConsentForm() {
  const t = useT();
  const [state, formAction] = useActionState(acceptConsent, null);
  return (
    <form action={formAction} className="space-y-3">
      <SubmitButton label={t('I have read the privacy text and accept it')} pendingLabel={t('Saving...')} />
      <FormMessages state={state} />
    </form>
  );
}
