'use client';

import { useActionState } from 'react';
import { addCompetition } from '@/app/_actions/competitions';
import { Field } from '@/components/field';
import { FormMessages } from '@/components/form-messages';
import { SubmitButton } from '@/components/submit-button';
import { inputClass } from '@/components/styles';
import { LOCATION_MAX, NAME_MAX } from '@/lib/competitions';
import { useT } from '#language';

// Adds one competition for an athlete. It shows on the calendar on its date, and can be graded after that day.
export function CompetitionForm({ athletes, today }: { athletes: { id: string; name: string }[]; today: string }) {
  const t = useT();
  const [state, formAction] = useActionState(addCompetition, null);

  return (
    <form action={formAction} className="space-y-4" noValidate>
      <Field id="competition-athlete" label={t('Athlete')} error={state?.fieldErrors?.clientId}>
        <select id="competition-athlete" name="clientId" defaultValue={athletes[0]?.id} className={inputClass}>
          {athletes.map((athlete) => (
            <option key={athlete.id} value={athlete.id}>
              {athlete.name}
            </option>
          ))}
        </select>
      </Field>
      <Field id="competition-name" label={t('Competition')} error={state?.fieldErrors?.name}>
        <input
          id="competition-name"
          name="name"
          type="text"
          maxLength={NAME_MAX}
          defaultValue={state?.values?.name}
          className={inputClass}
        />
      </Field>
      <Field id="competition-date" label={t('Date')} error={state?.fieldErrors?.eventDate}>
        <input id="competition-date" name="eventDate" type="date" defaultValue={state?.values?.eventDate ?? today} className={inputClass} />
      </Field>
      <Field id="competition-location" label={t('Place (optional)')} error={state?.fieldErrors?.location}>
        <input
          id="competition-location"
          name="location"
          type="text"
          maxLength={LOCATION_MAX}
          defaultValue={state?.values?.location}
          className={inputClass}
        />
      </Field>
      <FormMessages state={state} />
      <SubmitButton label={t('Add competition')} pendingLabel={t('Adding...')} />
    </form>
  );
}
