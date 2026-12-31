'use client';

import Link from 'next/link';
import { useActionState } from 'react';
import { setNewPassword } from '@/app/_actions/auth';
import { Field } from '@/components/field';
import { FormMessages } from '@/components/form-messages';
import { SubmitButton } from '@/components/submit-button';
import { buttonClass, inputClass, linkClass } from '@/components/styles';
import type { FormState } from '@/lib/form-state';
import { FORGOT_PATH } from '@/lib/password-reset';
import { PASSWORD_MAX, PASSWORD_MIN } from '@/lib/password';
import { useT } from '#language';

// The new password twice. Once saved, the form gives way to a button into the app (the person is signed in).
export function ResetPasswordForm() {
  const t = useT();
  const [state, formAction] = useActionState<FormState, FormData>(setNewPassword, null);

  if (state?.message) {
    return (
      <div className="space-y-4">
        <FormMessages state={state} />
        <Link href="/" className={`${buttonClass} w-full`}>
          {t('Open NOVA')}
        </Link>
      </div>
    );
  }

  return (
    <form action={formAction} className="space-y-4" noValidate>
      <Field id="password-new" label={t('New password')} error={state?.fieldErrors?.newPassword} hint={t('At least {0} characters.', PASSWORD_MIN)}>
        <input id="password-new" name="newPassword" type="password" autoComplete="new-password" maxLength={PASSWORD_MAX} className={inputClass} />
      </Field>
      <Field id="password-confirm" label={t('New password again')} error={state?.fieldErrors?.confirmPassword}>
        <input id="password-confirm" name="confirmPassword" type="password" autoComplete="new-password" maxLength={PASSWORD_MAX} className={inputClass} />
      </Field>
      <FormMessages state={state} />
      {state?.code === 'expired' ? (
        <p className="text-sm">
          <Link href={FORGOT_PATH} className={`${linkClass} inline-flex min-h-11 items-center`}>
            {t('Email me a new link')}
          </Link>
        </p>
      ) : null}
      <SubmitButton label={t('Save new password')} pendingLabel={t('Saving...')} />
    </form>
  );
}
