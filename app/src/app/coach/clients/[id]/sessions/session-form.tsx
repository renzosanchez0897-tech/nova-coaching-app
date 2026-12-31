'use client';

import { useActionState, useState } from 'react';
import { addCoachingSession } from '@/app/_actions/coaching-sessions';
import { Field } from '@/components/field';
import { FormMessages } from '@/components/form-messages';
import { SubmitButton } from '@/components/submit-button';
import { inputClass } from '@/components/styles';
import { useT } from '#language';

// Books one session. The picker shows the coach's local time; the stored value is the same moment as an ISO time.
export function SessionForm({ clientId }: { clientId: string }) {
  const t = useT();
  const [state, formAction] = useActionState(addCoachingSession, null);
  const [local, setLocal] = useState('');
  const [startsAt, setStartsAt] = useState('');

  return (
    <form action={formAction} className="space-y-4" noValidate>
      <input type="hidden" name="clientId" value={clientId} />
      <input type="hidden" name="startsAt" value={startsAt} />
      <Field id="session-title" label={t('Title')} error={state?.fieldErrors?.title}>
        <input
          id="session-title"
          name="title"
          type="text"
          maxLength={80}
          defaultValue={state?.values?.title}
          className={inputClass}
        />
      </Field>
      <Field id="session-start" label={t('Date and time')} error={state?.fieldErrors?.startsAt}>
        <input
          id="session-start"
          type="datetime-local"
          value={local}
          onChange={(event) => {
            setLocal(event.target.value);
            setStartsAt(event.target.value ? new Date(event.target.value).toISOString() : '');
          }}
          className={inputClass}
        />
      </Field>
      <Field id="session-minutes" label={t('Length in minutes')} hint={t('5 to 480.')} error={state?.fieldErrors?.durationMinutes}>
        <input
          id="session-minutes"
          name="durationMinutes"
          type="number"
          inputMode="numeric"
          min={5}
          max={480}
          defaultValue={state?.values?.durationMinutes ?? '60'}
          className={inputClass}
        />
      </Field>
      <FormMessages state={state} />
      <SubmitButton label={t('Book session')} pendingLabel={t('Booking...')} />
    </form>
  );
}
