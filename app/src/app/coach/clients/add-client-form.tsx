'use client';

import { useActionState } from 'react';
import { addClient } from '@/app/_actions/clients';
import { CopyButton } from '@/components/copy-button';
import { Field } from '@/components/field';
import { FormMessages } from '@/components/form-messages';
import { SubmitButton } from '@/components/submit-button';
import { inputClass, cardClass } from '@/components/styles';
import { useT } from '#language';

// canEmail: whether this deployment can send emails. Without it the invite box is hidden and the coach shares the code.
export function AddClientForm({ phases, canEmail }: { phases: { id: string; name: string }[]; canEmail: boolean }) {
  const t = useT();
  const [state, formAction] = useActionState(addClient, null);
  return (
    <div className="space-y-4">
      <form action={formAction} className="space-y-4" noValidate>
        <Field id="client-name" label={t('Client name')} error={state?.fieldErrors?.name}>
          <input id="client-name" name="name" type="text" maxLength={80} defaultValue={state?.values?.name} className={inputClass} />
        </Field>
        <Field
          id="client-email"
          label={t('Contact email (optional)')}
          hint={t('The client must join with this email.')}
          error={state?.fieldErrors?.contactEmail}
        >
          <input id="client-email" name="contactEmail" type="email" defaultValue={state?.values?.contactEmail} className={inputClass} />
        </Field>
        {canEmail ? (
          <label className="flex min-h-11 items-center gap-3 text-sm text-neutral-800">
            <input
              type="checkbox"
              name="emailInvite"
              defaultChecked={state?.values ? state.values.emailInvite === 'on' : true}
              className="h-5 w-5 shrink-0 accent-primary"
            />
            {t('Email the invite, with the app link and the join code')}
          </label>
        ) : null}
        <Field
          id="client-birth-date"
          label={t('Date of birth')}
          hint={t('Required. Clients must be 18 or over.')}
          error={state?.fieldErrors?.birthDate}
        >
          <input
            id="client-birth-date"
            name="birthDate"
            type="date"
            required
            defaultValue={state?.values?.birthDate}
            className={inputClass}
          />
        </Field>
        <Field
          id="client-phase"
          label={t('Starting phase (optional)')}
          hint={t('Leave it as No phase to add the client without one. The coach can move them later.')}
          error={state?.fieldErrors?.programPhaseId}
        >
          <select id="client-phase" name="programPhaseId" defaultValue={state?.values?.programPhaseId ?? ''} className={inputClass}>
            <option value="">{t('No phase')}</option>
            {phases.map((phase) => (
              <option key={phase.id} value={phase.id}>
                {t(phase.name)}
              </option>
            ))}
          </select>
        </Field>
        <FormMessages state={state} />
        <SubmitButton label={t('Add client')} pendingLabel={t('Adding...')} />
      </form>
      {state?.code ? (
        <div className={`${cardClass} space-y-2`}>
          <p className="text-sm text-neutral-700">{t('Join code')}</p>
          <p className="font-mono text-2xl tracking-widest text-neutral-900" aria-label={t('Join code {0}', state.code.split('').join(' '))}>
            {state.code}
          </p>
          <CopyButton text={state.code} label={t('Copy code')} />
        </div>
      ) : null}
    </div>
  );
}
