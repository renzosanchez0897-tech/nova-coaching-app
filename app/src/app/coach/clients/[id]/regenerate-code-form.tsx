'use client';

import { useActionState } from 'react';
import { emailClientInvite, regenerateJoinCode } from '@/app/_actions/clients';
import { CopyButton } from '@/components/copy-button';
import { FormMessages } from '@/components/form-messages';
import { SubmitButton } from '@/components/submit-button';
import type { FormState } from '@/lib/form-state';
import { cardClass } from '@/components/styles';
import { useT } from '#language';

// Both choices make a new code: one emails it with the app's link, the other only shows it. One form holds both, so only
// the newest code is ever on screen.
export function RegenerateCodeForm({ clientId, email, canEmail }: { clientId: string; email: string | null; canEmail: boolean }) {
  const t = useT();
  const [state, formAction] = useActionState(
    (_state: FormState, formData: FormData) => (formData.get('send') === 'email' ? emailClientInvite(clientId) : regenerateJoinCode(clientId)),
    null,
  );
  return (
    <div className="space-y-3">
      {canEmail ? (
        <p className="text-sm text-neutral-700">
          {email ? t('The invite goes to {0}, with the app link and a new join code.', email) : t('Save an email for this client to send the invite by email.')}
        </p>
      ) : null}
      <form action={formAction} className="flex flex-wrap gap-3">
        {canEmail && email ? <SubmitButton name="send" value="email" label={t('Email the invite')} pendingLabel={t('Sending...')} /> : null}
        <SubmitButton name="send" value="code" label={t('Make a new join code')} pendingLabel={t('Making code...')} variant="secondary" />
      </form>
      <FormMessages state={state} />
      {state?.code ? (
        <div className={`${cardClass} space-y-2`}>
          <p className="font-mono text-2xl tracking-widest text-neutral-900">{state.code}</p>
          <CopyButton text={state.code} label={t('Copy code')} />
        </div>
      ) : null}
    </div>
  );
}
