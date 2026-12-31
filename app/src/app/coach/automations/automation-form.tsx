'use client';

import { useActionState } from 'react';
import { Field } from '@/components/field';
import { FormMessages } from '@/components/form-messages';
import { SubmitButton } from '@/components/submit-button';
import { inputClass } from '@/components/styles';
import { ACTIONS, AUTOMATION_NAME_MAX, TRIGGERS } from '@/lib/automations';
import type { FormState } from '@/lib/form-state';
import { useT } from '#language';

// Adds an automation. Payment triggers are offered only once Stripe is connected. The server action checks it again.
export function AutomationForm({
  action,
  stripeConnected,
}: {
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  stripeConnected: boolean;
}) {
  const t = useT();
  const [state, formAction] = useActionState(action, null);
  const values = state?.values;
  return (
    <form action={formAction} className="space-y-4" noValidate>
      <Field id="automation-name" label={t('Name')} error={state?.fieldErrors?.name}>
        <input
          id="automation-name"
          name="name"
          type="text"
          maxLength={AUTOMATION_NAME_MAX}
          defaultValue={values?.name ?? ''}
          className={inputClass}
        />
      </Field>
      <Field id="automation-trigger" label={t('When')} error={state?.fieldErrors?.trigger}>
        <select id="automation-trigger" name="trigger" defaultValue={values?.trigger ?? ''} className={inputClass}>
          <option value="">{t('Choose when this runs')}</option>
          {TRIGGERS.map((trigger) => {
            const locked = trigger.needsStripe && !stripeConnected;
            return (
              <option key={trigger.value} value={trigger.value} disabled={locked}>
                {locked ? t('{0} (connect Stripe first)', t(trigger.label)) : t(trigger.label)}
              </option>
            );
          })}
        </select>
      </Field>
      <Field id="automation-action" label={t('Then')} error={state?.fieldErrors?.action}>
        <select id="automation-action" name="action" defaultValue={values?.action ?? ''} className={inputClass}>
          <option value="">{t('Choose what it does')}</option>
          {ACTIONS.map((item) => (
            <option key={item.value} value={item.value}>
              {t(item.label)}
            </option>
          ))}
        </select>
      </Field>
      <FormMessages state={state} />
      <SubmitButton label={t('Save automation')} pendingLabel={t('Saving...')} />
    </form>
  );
}
