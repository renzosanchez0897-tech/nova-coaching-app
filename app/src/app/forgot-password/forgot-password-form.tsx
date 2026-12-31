'use client';

import { useActionState } from 'react';
import { requestPasswordReset } from '@/app/_actions/auth';
import { Field } from '@/components/field';
import { FormMessages } from '@/components/form-messages';
import { SubmitButton } from '@/components/submit-button';
import { inputClass } from '@/components/styles';
import { useT } from '#language';

// The email box. After sending, the form stays, so the person can send again to a corrected email.
export function ForgotPasswordForm() {
  const t = useT();
  const [state, formAction] = useActionState(requestPasswordReset, null);
  return (
    <form action={formAction} className="space-y-4" noValidate>
      <Field id="email" label={t('Email')} error={state?.fieldErrors?.email}>
        <input id="email" name="email" type="email" autoComplete="email" defaultValue={state?.values?.email} className={inputClass} />
      </Field>
      <FormMessages state={state} />
      <SubmitButton label={t('Email me a reset link')} pendingLabel={t('Sending...')} />
    </form>
  );
}
