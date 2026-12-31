'use client';

import { useActionState, useState, useSyncExternalStore } from 'react';
import { assignWorkout } from '@/app/_actions/assignments';
import { Field } from '@/components/field';
import { FormMessages } from '@/components/form-messages';
import { SubmitButton } from '@/components/submit-button';
import { inputClass } from '@/components/styles';
import { localIsoDate } from '@/lib/dates';
import { useT } from '#language';

const subscribeToNothing = () => () => {};

// The default date is the coach's device date. The server cannot know it, so the first server render leaves
// the date empty and the browser fills in its own date after it loads.
export function AssignForm({ clientId, workouts }: { clientId: string; workouts: { id: string; name: string }[] }) {
  const t = useT();
  const [state, formAction] = useActionState(assignWorkout, null);
  const deviceToday = useSyncExternalStore(subscribeToNothing, () => localIsoDate(), () => '');
  const [chosenDate, setChosenDate] = useState<string | null>(null);

  if (workouts.length === 0) {
    return <p className="text-sm text-neutral-700">{t('Build a workout first, then you can assign it here.')}</p>;
  }
  return (
    <form action={formAction} className="space-y-4" noValidate>
      <input type="hidden" name="clientId" value={clientId} />
      <Field id="assign-workout" label={t('Workout')} error={state?.fieldErrors?.workoutId}>
        <select id="assign-workout" name="workoutId" defaultValue={state?.values?.workoutId ?? ''} className={inputClass}>
          <option value="" disabled>
            {t('Choose a workout')}
          </option>
          {workouts.map((workout) => (
            <option key={workout.id} value={workout.id}>
              {workout.name}
            </option>
          ))}
        </select>
      </Field>
      <Field id="assign-date" label={t('Date')} error={state?.fieldErrors?.date}>
        <input
          id="assign-date"
          name="date"
          type="date"
          value={chosenDate ?? state?.values?.date ?? deviceToday}
          onChange={(event) => setChosenDate(event.target.value)}
          className={inputClass}
        />
      </Field>
      <FormMessages state={state} />
      <SubmitButton label={t('Assign workout')} pendingLabel={t('Assigning...')} />
    </form>
  );
}
