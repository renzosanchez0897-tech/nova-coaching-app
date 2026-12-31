'use client';

import Link from 'next/link';
import { useActionState, useState, useSyncExternalStore } from 'react';
import { assignSupplement } from '@/app/_actions/supplements';
import { Field } from '@/components/field';
import { FormMessages } from '@/components/form-messages';
import { SubmitButton } from '@/components/submit-button';
import { inputClass, linkClass } from '@/components/styles';
import { localIsoDate } from '@/lib/dates';
import { useT } from '#language';

const subscribeToNothing = () => () => {};

export type SupplementChoice = { id: string; name: string; default_dose: string | null };

// The start date defaults to the coach's device date. The first server render leaves it empty, as AssignForm does.
export function AssignSupplementForm({ clientId, supplements }: { clientId: string; supplements: SupplementChoice[] }) {
  const t = useT();
  const [state, formAction] = useActionState(assignSupplement, null);
  const deviceToday = useSyncExternalStore(subscribeToNothing, () => localIsoDate(), () => '');
  const [chosenStart, setChosenStart] = useState<string | null>(null);

  if (supplements.length === 0) {
    return (
      <p className="text-sm text-neutral-700">
        {t('Add a supplement to your library first. ')}
        <Link href="/coach/supplements" className={linkClass}>
          {t('Open the supplement library')}
        </Link>
        .
      </p>
    );
  }
  return (
    <form action={formAction} className="space-y-4" noValidate>
      <input type="hidden" name="clientId" value={clientId} />
      <Field id="assign-supplement" label={t('Supplement')} error={state?.fieldErrors?.supplementId}>
        <select id="assign-supplement" name="supplementId" defaultValue={state?.values?.supplementId ?? ''} className={inputClass}>
          <option value="" disabled>
            {t('Choose a supplement')}
          </option>
          {supplements.map((supplement) => (
            <option key={supplement.id} value={supplement.id}>
              {supplement.default_dose ? `${supplement.name} (${supplement.default_dose})` : supplement.name}
            </option>
          ))}
        </select>
      </Field>
      <Field id="assign-supplement-dose" label={t('Dose')} error={state?.fieldErrors?.dose}>
        <input id="assign-supplement-dose" name="dose" type="text" maxLength={80} defaultValue={state?.values?.dose ?? ''} className={inputClass} />
      </Field>
      <Field id="assign-supplement-timing" label={t('Timing (optional)')} hint={t('For example "with breakfast".')} error={state?.fieldErrors?.timing}>
        <input id="assign-supplement-timing" name="timing" type="text" maxLength={80} defaultValue={state?.values?.timing ?? ''} className={inputClass} />
      </Field>
      <Field id="assign-supplement-start" label={t('Starts on')} error={state?.fieldErrors?.startsOn}>
        <input
          id="assign-supplement-start"
          name="startsOn"
          type="date"
          value={chosenStart ?? state?.values?.startsOn ?? deviceToday}
          onChange={(event) => setChosenStart(event.target.value)}
          className={inputClass}
        />
      </Field>
      <Field id="assign-supplement-end" label={t('Ends on (optional, blank means open)')} error={state?.fieldErrors?.endsOn}>
        <input id="assign-supplement-end" name="endsOn" type="date" defaultValue={state?.values?.endsOn ?? ''} className={inputClass} />
      </Field>
      <FormMessages state={state} />
      <SubmitButton label={t('Assign supplement')} pendingLabel={t('Assigning...')} />
    </form>
  );
}
