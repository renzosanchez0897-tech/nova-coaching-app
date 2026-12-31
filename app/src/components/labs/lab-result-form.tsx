'use client';

import { useActionState } from 'react';
import { addLabResult } from '@/app/_actions/labs';
import { Field } from '@/components/field';
import { FormMessages } from '@/components/form-messages';
import { SubmitButton } from '@/components/submit-button';
import { inputClass } from '@/components/styles';
import { useT } from '#language';

// One marker from one test. With a list of clients, the coach picks the client; on a client's own tab the client is fixed.
export function LabResultForm({
  clients,
  clientId,
  today,
}: {
  clients?: { id: string; name: string }[];
  clientId?: string;
  today: string;
}) {
  const t = useT();
  const [state, formAction] = useActionState(addLabResult, null);
  const values = state?.values ?? {};
  const fieldErrors = state?.fieldErrors ?? {};

  return (
    <form action={formAction} className="grid gap-4 sm:grid-cols-2" noValidate>
      {clients ? (
        <Field id="lab-client" label={t('Client')} error={fieldErrors.clientId}>
          <select id="lab-client" name="clientId" defaultValue={values.clientId ?? ''} className={inputClass}>
            <option value="" disabled>
              {t('Choose a client')}
            </option>
            {clients.map((client) => (
              <option key={client.id} value={client.id}>
                {client.name}
              </option>
            ))}
          </select>
        </Field>
      ) : (
        <input type="hidden" name="clientId" value={clientId ?? ''} />
      )}
      <Field id="lab-marker" label={t('Marker')} hint={t('For example, Ferritin or HbA1c.')} error={fieldErrors.marker}>
        <input id="lab-marker" name="marker" type="text" maxLength={80} defaultValue={values.marker} className={inputClass} />
      </Field>
      <Field id="lab-value" label={t('Value')} error={fieldErrors.value}>
        <input id="lab-value" name="value" type="text" inputMode="decimal" defaultValue={values.value} className={inputClass} />
      </Field>
      <Field id="lab-unit" label={t('Unit')} hint={t('For example, ug/L or mmol/L.')} error={fieldErrors.unit}>
        <input id="lab-unit" name="unit" type="text" maxLength={20} defaultValue={values.unit} className={inputClass} />
      </Field>
      <Field id="lab-low" label={t('Range from (optional)')} error={fieldErrors.reference_low}>
        <input id="lab-low" name="reference_low" type="text" inputMode="decimal" defaultValue={values.reference_low} className={inputClass} />
      </Field>
      <Field id="lab-high" label={t('Range to (optional)')} error={fieldErrors.reference_high}>
        <input id="lab-high" name="reference_high" type="text" inputMode="decimal" defaultValue={values.reference_high} className={inputClass} />
      </Field>
      <Field id="lab-taken" label={t('Taken on')} error={fieldErrors.taken_on}>
        <input id="lab-taken" name="taken_on" type="date" max={today} defaultValue={values.taken_on ?? today} className={inputClass} />
      </Field>
      <div className="space-y-3 sm:col-span-2">
        <FormMessages state={state} />
        <SubmitButton label={t('Save result')} pendingLabel={t('Saving...')} />
      </div>
    </form>
  );
}
