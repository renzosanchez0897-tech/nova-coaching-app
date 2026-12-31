'use client';

import { useActionState } from 'react';
import { addCardioSession } from '@/app/_actions/cardio';
import { Field } from '@/components/field';
import { FormMessages } from '@/components/form-messages';
import { SubmitButton } from '@/components/submit-button';
import { inputClass } from '@/components/styles';
import { CARDIO_INTENSITIES, CARDIO_KINDS, CARDIO_KIND_LABEL } from '@/lib/cardio';
import type { FormState } from '@/lib/form-state';
import { useT } from '#language';

// Assigns one cardio session. The date starts on today's date (the coach's device date, passed in by the page).
export function CardioForm({ clientId, today }: { clientId: string; today: string }) {
  const t = useT();
  const [state, formAction] = useActionState<FormState, FormData>(addCardioSession, null);
  const values = state?.values;
  return (
    <form action={formAction} className="grid gap-4 sm:grid-cols-2" noValidate>
      <input type="hidden" name="clientId" value={clientId} />
      <Field id="cardio-name" label={t('Session name')} error={state?.fieldErrors?.name}>
        <input id="cardio-name" name="name" type="text" maxLength={80} defaultValue={values?.name} className={inputClass} />
      </Field>
      <Field id="cardio-kind" label={t('Kind')} error={state?.fieldErrors?.kind}>
        <select id="cardio-kind" name="kind" defaultValue={values?.kind ?? 'run'} className={inputClass}>
          {CARDIO_KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {t(CARDIO_KIND_LABEL[kind])}
            </option>
          ))}
        </select>
      </Field>
      <Field id="cardio-minutes" label={t('Minutes')} error={state?.fieldErrors?.durationMinutes}>
        <input
          id="cardio-minutes"
          name="durationMinutes"
          type="number"
          inputMode="numeric"
          min={1}
          max={600}
          defaultValue={values?.durationMinutes ?? '30'}
          className={inputClass}
        />
      </Field>
      <Field id="cardio-intensity" label={t('Intensity (optional)')} error={state?.fieldErrors?.intensity}>
        <select id="cardio-intensity" name="intensity" defaultValue={values?.intensity ?? ''} className={inputClass}>
          <option value="">{t('Not set')}</option>
          {CARDIO_INTENSITIES.map((intensity) => (
            <option key={intensity} value={intensity}>
              {t(intensity[0].toUpperCase() + intensity.slice(1))}
            </option>
          ))}
        </select>
      </Field>
      <Field id="cardio-date" label={t('Day')} error={state?.fieldErrors?.assignedOn}>
        <input id="cardio-date" name="assignedOn" type="date" defaultValue={values?.assignedOn ?? today} className={inputClass} />
      </Field>
      <Field id="cardio-notes" label={t('Notes (optional)')} error={state?.fieldErrors?.notes}>
        <textarea id="cardio-notes" name="notes" rows={2} maxLength={1000} defaultValue={values?.notes} className={inputClass} />
      </Field>
      <div className="sm:col-span-2 space-y-3">
        <FormMessages state={state} />
        <SubmitButton label={t('Add cardio')} pendingLabel={t('Adding...')} />
      </div>
    </form>
  );
}
