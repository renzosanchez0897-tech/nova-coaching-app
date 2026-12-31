'use client';

import { useActionState, useEffect, useRef } from 'react';
import { changePassword } from '../_actions/settings';
import { Field } from '@/components/field';
import { FormMessages } from '@/components/form-messages';
import { SubmitButton } from '@/components/submit-button';
import { inputClass } from '@/components/styles';
import type { FormState } from '@/lib/form-state';
import { PASSWORD_MAX, PASSWORD_MIN } from '@/lib/password';
import { useT } from '#language';

// Change password: the current one, then the new one twice. The fields are emptied after a change; on an error the
// client types them again (passwords are never sent back to the page).
export function PasswordForm() {
  const t = useT();
  const [state, formAction] = useActionState<FormState, FormData>(changePassword, null);
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state?.message) form.current?.reset();
  }, [state]);

  return (
    <form ref={form} action={formAction} className="space-y-4" noValidate>
      <Field id="password-current" label={t('Current password')} error={state?.fieldErrors?.currentPassword}>
        <input id="password-current" name="currentPassword" type="password" autoComplete="current-password" className={inputClass} />
      </Field>
      <Field id="password-new" label={t('New password')} error={state?.fieldErrors?.newPassword} hint={t('At least {0} characters.', PASSWORD_MIN)}>
        <input id="password-new" name="newPassword" type="password" autoComplete="new-password" maxLength={PASSWORD_MAX} className={inputClass} />
      </Field>
      <Field id="password-confirm" label={t('New password again')} error={state?.fieldErrors?.confirmPassword}>
        <input id="password-confirm" name="confirmPassword" type="password" autoComplete="new-password" maxLength={PASSWORD_MAX} className={inputClass} />
      </Field>
      <FormMessages state={state} />
      <SubmitButton label={t('Change password')} pendingLabel={t('Changing...')} variant="secondary" />
    </form>
  );
}
