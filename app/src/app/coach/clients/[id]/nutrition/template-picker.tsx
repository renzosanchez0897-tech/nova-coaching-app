'use client';

import { useActionState } from 'react';
import { copyMealPlanTemplateToClient } from '@/app/_actions/nutrition';
import { Field } from '@/components/field';
import { FormMessages } from '@/components/form-messages';
import { SubmitButton } from '@/components/submit-button';
import { cardClass, inputClass } from '@/components/styles';
import { useT } from '#language';

export type TemplateOption = { id: string; name: string; planType: 'food' | 'macro' };

// Copies one of the coach's meal plan templates into this client's plan. Saving ends the previous plan.
export function TemplatePicker({ clientId, templates }: { clientId: string; templates: TemplateOption[] }) {
  const t = useT();
  const [state, formAction] = useActionState(copyMealPlanTemplateToClient, null);
  const error = state?.fieldErrors?.templateId;

  if (templates.length === 0) {
    return <p className="text-sm text-neutral-700">{t('No meal plan templates yet. Build one under Meal plans, then copy it here.')}</p>;
  }

  return (
    <form action={formAction} className={`${cardClass} space-y-3`} noValidate>
      <input type="hidden" name="clientId" value={clientId} />
      <Field id="templateId" label={t('Meal plan template')} error={error}>
        <select id="templateId" name="templateId" defaultValue="" className={inputClass}>
          <option value="" disabled>
            {t('Choose a template')}
          </option>
          {templates.map((template) => (
            <option key={template.id} value={template.id}>
              {template.name}
              {template.planType === 'macro' ? ` ${t('(daily targets only)')}` : ''}
            </option>
          ))}
        </select>
      </Field>
      <FormMessages state={state} />
      <SubmitButton label={t("Copy to client's plan")} pendingLabel={t('Copying...')} />
    </form>
  );
}
