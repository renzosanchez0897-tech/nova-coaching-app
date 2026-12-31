'use client';

import { useActionState } from 'react';
import { MUSCLE_GROUPS } from '@/lib/constants';
import type { FormState } from '@/lib/form-state';
import { Field } from '@/components/field';
import { FormMessages } from '@/components/form-messages';
import { SubmitButton } from '@/components/submit-button';
import { inputClass } from '@/components/styles';
import { useT } from '#language';

export type ExerciseValues = { name: string; muscleGroup: string; equipment: string; cue: string };

// Used for adding and editing. The server action is passed in, already bound to an exercise id when editing.
export function ExerciseForm({
  action,
  initial,
  submitLabel,
}: {
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  initial?: ExerciseValues;
  submitLabel: string;
}) {
  const t = useT();
  const [state, formAction] = useActionState(action, null);
  const values = state?.values;
  return (
    <form action={formAction} className="space-y-4" noValidate>
      <Field id="exercise-name" label={t('Name')} error={state?.fieldErrors?.name}>
        <input id="exercise-name" name="name" type="text" maxLength={80} defaultValue={values?.name ?? initial?.name ?? ''} className={inputClass} />
      </Field>
      <Field id="exercise-muscle" label={t('Muscle group')} error={state?.fieldErrors?.muscleGroup}>
        <select id="exercise-muscle" name="muscleGroup" defaultValue={values?.muscleGroup ?? initial?.muscleGroup ?? ''} className={inputClass}>
          <option value="" disabled>
            {t('Choose a muscle group')}
          </option>
          {MUSCLE_GROUPS.map((group) => (
            <option key={group} value={group}>
              {t(group)}
            </option>
          ))}
        </select>
      </Field>
      <Field id="exercise-equipment" label={t('Equipment (optional)')} error={state?.fieldErrors?.equipment}>
        <input id="exercise-equipment" name="equipment" type="text" maxLength={80} defaultValue={values?.equipment ?? initial?.equipment ?? ''} className={inputClass} />
      </Field>
      <Field id="exercise-cue" label={t('Cue (optional, one line)')} error={state?.fieldErrors?.cue}>
        <input id="exercise-cue" name="cue" type="text" maxLength={140} defaultValue={values?.cue ?? initial?.cue ?? ''} className={inputClass} />
      </Field>
      <FormMessages state={state} />
      <SubmitButton label={submitLabel} pendingLabel={t('Saving...')} />
    </form>
  );
}
