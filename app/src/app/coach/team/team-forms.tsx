'use client';

import { useActionState } from 'react';
import { addCoach, resendCoachInvite, updateAccount } from '@/app/_actions/team';
import { Field } from '@/components/field';
import { FormMessages } from '@/components/form-messages';
import { SubmitButton } from '@/components/submit-button';
import { inputClass } from '@/components/styles';
import { useT } from '#language';

// Owner only. Sends the new coach an email with a link to create their coach profile.
export function AddCoachForm() {
  const t = useT();
  const [state, formAction] = useActionState(addCoach, null);
  return (
    <form action={formAction} className="space-y-4" noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="add-coach-name" label={t('Name')} error={state?.fieldErrors?.name}>
          <input id="add-coach-name" name="name" type="text" autoComplete="off" maxLength={80} defaultValue={state?.values?.name} className={inputClass} />
        </Field>
        <Field id="add-coach-email" label={t('Email')} error={state?.fieldErrors?.email}>
          <input id="add-coach-email" name="email" type="email" autoComplete="off" maxLength={254} defaultValue={state?.values?.email} className={inputClass} />
        </Field>
      </div>
      <FormMessages state={state} />
      <SubmitButton label={t('Send invite')} pendingLabel={t('Sending invite...')} />
    </form>
  );
}

// Sends a pending invite again with a new link; the old link stops working.
export function ResendInviteForm({ inviteId }: { inviteId: string }) {
  const t = useT();
  const [state, formAction] = useActionState(resendCoachInvite, null);
  return (
    <form action={formAction} className="space-y-2">
      <input type="hidden" name="inviteId" value={inviteId} />
      <SubmitButton label={t('Resend')} pendingLabel={t('Sending...')} variant="secondary" />
      <FormMessages state={state} />
    </form>
  );
}

export function AccountForm({ name, unit }: { name: string; unit: string }) {
  const t = useT();
  const [state, formAction] = useActionState(updateAccount, null);
  return (
    <form action={formAction} className="space-y-4" noValidate>
      <Field id="account-name-edit" label={t('Account name')} error={state?.fieldErrors?.name}>
        <input id="account-name-edit" name="name" type="text" maxLength={80} defaultValue={state?.values?.name ?? name} className={inputClass} />
      </Field>
      <Field id="account-unit-edit" label={t('Weight unit')} error={state?.fieldErrors?.unit}>
        <select id="account-unit-edit" name="unit" defaultValue={state?.values?.unit ?? unit} className={inputClass}>
          <option value="kg">kg</option>
          <option value="lb">lb</option>
        </select>
      </Field>
      <FormMessages state={state} />
      <SubmitButton label={t('Save account')} pendingLabel={t('Saving...')} />
    </form>
  );
}
