'use client';

import { useActionState, useState, useSyncExternalStore } from 'react';
import { signInAsClient } from '@/app/_actions/auth';
import { Field } from '@/components/field';
import { FormMessages } from '@/components/form-messages';
import { ForgotPasswordLink } from '@/components/forgot-password-link';
import { KeepConnectedBox } from '@/components/keep-connected-box';
import { SubmitButton } from '@/components/submit-button';
import { inputClass, linkClass } from '@/components/styles';
import { joinCodeFromHash } from '@/lib/join-code';
import { useT } from '#language';

// The part of the address after the #, where the invite email's link carries the join code.
function watchHash(changed: () => void) {
  window.addEventListener('hashchange', changed);
  return () => window.removeEventListener('hashchange', changed);
}

// The client form: email and password. The join code is only needed once, the first time a client joins a coach.
// On the sign-in page it stays hidden behind a link; on the sign-up page (joinOnly) it is always shown.
// With a code the form creates the account and joins the coach. Without one it signs a client back in.
// A client who comes from the invite email finds the code already filled in.
export function ClientJoinForm({ next, signInLabel, joinOnly = false }: { next: string; signInLabel: string; joinOnly?: boolean }) {
  const t = useT();
  const [state, formAction] = useActionState(signInAsClient, null);
  const linkCode = joinCodeFromHash(useSyncExternalStore(watchHash, () => window.location.hash, () => ''));
  // What the client chose and typed; null until they do. The choice to show or hide the code holds until the next answer
  // from the server, so an answer about the code (a login that has not joined yet) opens the box even after "Hide".
  const [codeChoice, setCodeChoice] = useState<{ open: boolean; answer: typeof state } | null>(null);
  const codeOpen = codeChoice !== null && codeChoice.answer === state ? codeChoice.open : null;
  const setCodeOpen = (open: boolean) => setCodeChoice({ open, answer: state });
  const [typedCode, setTypedCode] = useState<string | null>(null);
  const code = typedCode ?? state?.values?.code ?? linkCode;
  // The code box shows when the form is for joining, when the client opened it, or when there is already a code in it.
  const showCode = joinOnly || (codeOpen ?? (typedCode !== null || code !== '' || Boolean(state?.fieldErrors?.code)));
  const joining = showCode && code.trim() !== '';

  return (
    <form action={formAction} className="space-y-4" noValidate>
      <input type="hidden" name="next" value={next} />
      <Field id="email" label={t('Email')} hint={joining && linkCode !== '' ? t('Use the email your invite came to.') : undefined} error={state?.fieldErrors?.email}>
        <input id="email" name="email" type="email" autoComplete="email" defaultValue={state?.values?.email} className={inputClass} />
      </Field>
      <Field id="password" label={t('Password')} hint={joining ? t('At least 8 characters.') : undefined} error={state?.fieldErrors?.password}>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete={joining ? 'new-password' : 'current-password'}
          className={inputClass}
        />
      </Field>
      <ForgotPasswordLink />

      {showCode ? (
        <Field id="display-name" label={t('Your name')} error={state?.fieldErrors?.name}>
          <input
            id="display-name"
            name="name"
            type="text"
            autoComplete="name"
            maxLength={80}
            defaultValue={state?.values?.name}
            className={inputClass}
          />
        </Field>
      ) : null}

      {showCode ? (
        <Field id="join-code" label={t('Join code')} hint={linkCode !== '' && code === linkCode ? t('Filled in from your invite. You only need it once.') : t('From your coach. You only need it once, when you first join.')} error={state?.fieldErrors?.code}>
          <input
            id="join-code"
            name="code"
            type="text"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            value={code}
            onChange={(event) => setTypedCode(event.target.value)}
            className={`${inputClass} font-mono tracking-widest uppercase`}
          />
        </Field>
      ) : null}

      {joinOnly ? null : showCode ? (
        <button type="button" onClick={() => setCodeOpen(false)} className={`${linkClass} inline-flex min-h-11 items-center text-sm`}>
          {t('Already joined? Hide the join code')}
        </button>
      ) : (
        <button type="button" onClick={() => setCodeOpen(true)} className={`${linkClass} inline-flex min-h-11 items-center text-sm`}>
          {t('First time? Join with your code')}
        </button>
      )}

      <KeepConnectedBox />
      <FormMessages state={state} />
      <SubmitButton label={joinOnly || joining ? t('Create account and join') : signInLabel} pendingLabel={t('Working...')} />
    </form>
  );
}
