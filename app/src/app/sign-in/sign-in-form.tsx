'use client';

import { useActionState, useState } from 'react';
import { signIn } from '@/app/_actions/auth';
import { ClientJoinForm } from '@/components/client-join-form';
import { Field } from '@/components/field';
import { FormMessages } from '@/components/form-messages';
import { ForgotPasswordLink } from '@/components/forgot-password-link';
import { KeepConnectedBox } from '@/components/keep-connected-box';
import { SubmitButton } from '@/components/submit-button';
import { inputClass } from '@/components/styles';
import { WhoSwitch, type Who } from '@/components/who-switch';
import { useT } from '#language';

const HINTS: Record<Who, string> = {
  coach: 'Coaches sign in with their email and password.',
  client: 'Enter your email and password. First time here? Use the join code your coach gave you, and your name.',
};

// A sliding switch between the client and the coach sign-in. Each side has its own form and action.
export function SignInForm({ next, startAs }: { next: string; startAs: Who }) {
  const t = useT();
  const [who, setWho] = useState<Who>(startAs);

  return (
    <div className="space-y-4">
      <WhoSwitch
        value={who}
        onChange={setWho}
        groupLabel="Who is signing in"
        coachLabel="Sign in as Coach"
        clientLabel="Sign in as Client"
      />
      <p className="text-sm text-neutral-700">{t(HINTS[who])}</p>

      {who === 'coach' ? <CoachSignIn next={next} /> : <ClientJoinForm next={next} signInLabel={t('Sign in as Client')} />}
    </div>
  );
}

function CoachSignIn({ next }: { next: string }) {
  const t = useT();
  const [state, formAction] = useActionState(signIn, null);
  return (
    <>
      <form action={formAction} className="space-y-4" noValidate>
        <input type="hidden" name="next" value={next} />
        <Field id="email" label={t('Email')} error={state?.fieldErrors?.email}>
          <input id="email" name="email" type="email" autoComplete="email" defaultValue={state?.values?.email} className={inputClass} />
        </Field>
        <Field id="password" label={t('Password')} error={state?.fieldErrors?.password}>
          <input id="password" name="password" type="password" autoComplete="current-password" className={inputClass} />
        </Field>
        <ForgotPasswordLink />
        <KeepConnectedBox />
        <FormMessages state={state} />
        <SubmitButton label={t('Sign in as Coach')} pendingLabel={t('Signing in...')} />
      </form>
      <p className="text-sm text-neutral-700">{t('New coach? The account owner adds you by email, and the email has your link.')}</p>
    </>
  );
}
