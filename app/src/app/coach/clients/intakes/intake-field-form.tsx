'use client';

import { useActionState } from 'react';
import { saveIntakeField } from '@/app/_actions/workspace';
import { FormMessages } from '@/components/form-messages';
import { SubmitButton } from '@/components/submit-button';
import { inputClass } from '@/components/styles';
import { useT } from '#language';

export type IntakeQuestion = { id: string; label: string; type: string; profile_field: string | null };

// Which profile field an intake question fills in. Only the goal and the timezone can be chosen.
export function IntakeFieldForm({ question }: { question: IntakeQuestion }) {
  const t = useT();
  const [state, formAction] = useActionState(saveIntakeField, null);
  const id = question.id;
  return (
    <form action={formAction} className="flex flex-wrap items-end gap-3 py-3" noValidate>
      <input type="hidden" name="questionId" value={id} />
      <div className="min-w-0 flex-1 space-y-1">
        <label htmlFor={`intake-field-${id}`} className="block text-sm font-medium text-neutral-900">
          {t(question.label)}
        </label>
        <p className="text-xs text-neutral-600">{t('Answer type: {0}', t(question.type.replace('_', ' ')))}</p>
      </div>
      <div className="space-y-1">
        <select id={`intake-field-${id}`} name="profileField" defaultValue={question.profile_field ?? ''} className={`${inputClass} min-w-40`}>
          <option value="">{t('Fills nothing')}</option>
          <option value="goal">{t('Goal')}</option>
          <option value="timezone">{t('Timezone')}</option>
        </select>
      </div>
      <SubmitButton label={t('Save')} pendingLabel={t('Saving...')} />
      <div className="basis-full">
        <FormMessages state={state} />
      </div>
    </form>
  );
}
