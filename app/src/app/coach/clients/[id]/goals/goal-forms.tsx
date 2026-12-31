'use client';

import { useActionState } from 'react';
import { saveGoal } from '@/app/_actions/workspace';
import { cardClass, inputClass } from '@/components/styles';
import { Field } from '@/components/field';
import { FormMessages } from '@/components/form-messages';
import { SubmitButton } from '@/components/submit-button';
import type { GoalRecord } from '@/lib/clients/workspace';
import { useT } from '#language';

// One form for a new goal and for changing one. A goal passed in fills the fields and sends its id.
export function GoalForm({ clientId, goal }: { clientId: string; goal?: GoalRecord }) {
  const t = useT();
  const [state, formAction] = useActionState(saveGoal, null);
  const id = goal?.id ?? 'new';
  return (
    <form action={formAction} className={`${cardClass} space-y-4`} noValidate>
      <input type="hidden" name="clientId" value={clientId} />
      {goal ? <input type="hidden" name="goalId" value={goal.id} /> : null}
      <Field id={`goal-title-${id}`} label={t('Goal')}>
        <input
          id={`goal-title-${id}`}
          name="title"
          type="text"
          required
          maxLength={120}
          defaultValue={state?.values?.title ?? goal?.title ?? ''}
          className={inputClass}
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id={`goal-target-${id}`} label={t('Target (optional)')}>
          <input
            id={`goal-target-${id}`}
            name="target"
            type="text"
            maxLength={200}
            defaultValue={state?.values?.target ?? goal?.target ?? ''}
            className={inputClass}
          />
        </Field>
        <Field id={`goal-due-${id}`} label={t('Due date (optional)')}>
          <input
            id={`goal-due-${id}`}
            name="dueOn"
            type="date"
            defaultValue={state?.values?.dueOn ?? goal?.due_on ?? ''}
            className={inputClass}
          />
        </Field>
        <Field id={`goal-status-${id}`} label={t('Status')}>
          <select id={`goal-status-${id}`} name="status" defaultValue={goal?.status ?? 'open'} className={inputClass}>
            <option value="open">{t('Open')}</option>
            <option value="done">{t('Done')}</option>
            <option value="dropped">{t('Dropped')}</option>
          </select>
        </Field>
      </div>
      <FormMessages state={state} />
      <SubmitButton label={goal ? t('Save goal') : t('Add goal')} pendingLabel={t('Saving...')} />
    </form>
  );
}
