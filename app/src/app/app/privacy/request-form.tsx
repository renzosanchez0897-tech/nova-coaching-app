'use client';

import { useActionState } from 'react';
import { submitPrivacyRequest } from '../_actions/privacy-center';
import { Field } from '@/components/field';
import { FormMessages } from '@/components/form-messages';
import { SubmitButton } from '@/components/submit-button';
import { inputClass } from '@/components/styles';
import type { FormState } from '@/lib/form-state';
import { useT } from '#language';

// A privacy request for the coach: access, correction, export, deletion or withdrawal.
export function PrivacyRequestForm() {
  const t = useT();
  const [state, formAction] = useActionState<FormState, FormData>(submitPrivacyRequest, null);
  return (
    <form action={formAction} className="space-y-4" noValidate>
      <Field id="request-kind" label={t('What do you need?')} error={state?.fieldErrors?.kind}>
        <select id="request-kind" name="kind" defaultValue={state?.values?.kind ?? 'access'} className={inputClass}>
          <option value="access">{t('A copy of my information (access)')}</option>
          <option value="correction">{t('Correct something')}</option>
          <option value="export">{t('Export my data')}</option>
          <option value="deletion">{t('Delete my account')}</option>
          <option value="withdrawal">{t('Stop future use of my information')}</option>
        </select>
      </Field>
      <Field id="request-details" label={t('Details (optional)')} error={state?.fieldErrors?.details}>
        <textarea id="request-details" name="details" rows={3} maxLength={1000} defaultValue={state?.values?.details} className={inputClass} />
      </Field>
      <FormMessages state={state} />
      <SubmitButton label={t('Send request')} pendingLabel={t('Sending...')} />
    </form>
  );
}
