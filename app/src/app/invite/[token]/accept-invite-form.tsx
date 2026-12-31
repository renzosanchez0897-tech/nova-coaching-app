'use client';

import Link from 'next/link';
import { useActionState } from 'react';
import { createCoachProfile } from '@/app/_actions/auth';
import { acceptInvite } from '@/app/_actions/team';
import { Field } from '@/components/field';
import { FormMessages } from '@/components/form-messages';
import { KeepConnectedBox } from '@/components/keep-connected-box';
import { SubmitButton } from '@/components/submit-button';
import { inputClass, linkClass } from '@/components/styles';
import { useT } from '#language';

// A new coach: name and password. The email is the invited one, shown but not sent with the form.
export function CoachProfileForm({ token, email, name, signInHref }: { token: string; email: string; name: string; signInHref: string }) {
  const t = useT();
  const [state, formAction] = useActionState(createCoachProfile, null);
  return (
    <div className="space-y-4">
      <form action={formAction} className="space-y-4" noValidate>
        <input type="hidden" name="token" value={token} />
        <Field id="invite-email" label={t('Email')} hint={t('The invite is for this email. It cannot be changed.')}>
          <input id="invite-email" type="email" value={email} readOnly aria-readonly="true" className={`${inputClass} opacity-80`} />
        </Field>
        <Field id="invite-name" label={t('Your name')} error={state?.fieldErrors?.name}>
          <input
            id="invite-name"
            name="name"
            type="text"
            autoComplete="name"
            maxLength={80}
            defaultValue={state?.values?.name ?? name}
            className={inputClass}
          />
        </Field>
        <Field id="invite-password" label={t('Choose a password')} hint={t('At least 8 characters.')} error={state?.fieldErrors?.password}>
          <input id="invite-password" name="password" type="password" autoComplete="new-password" className={inputClass} />
        </Field>
        <KeepConnectedBox />
        <FormMessages state={state} />
        <SubmitButton label={t('Create coach profile')} pendingLabel={t('Creating profile...')} />
      </form>
      <p className="text-sm text-neutral-700">
        {t('Already have a login with this email? ')}
        <Link href={signInHref} className={linkClass}>
          {t('Sign in to join')}
        </Link>
      </p>
    </div>
  );
}

// Signed in with the invited email: join with a name.
export function AcceptInviteForm({ token, name }: { token: string; name: string }) {
  const t = useT();
  const [state, formAction] = useActionState(acceptInvite, null);
  return (
    <form action={formAction} className="space-y-4" noValidate>
      <input type="hidden" name="token" value={token} />
      <Field id="join-name" label={t('Your name')} error={state?.fieldErrors?.name}>
        <input id="join-name" name="name" type="text" autoComplete="name" maxLength={80} defaultValue={state?.values?.name ?? name} className={inputClass} />
      </Field>
      <FormMessages state={state} />
      <SubmitButton label={t('Join as coach')} pendingLabel={t('Joining...')} />
    </form>
  );
}
