'use client';

import Link from 'next/link';
import { useActionState, useState, useSyncExternalStore } from 'react';
import { assignHabit } from '@/app/_actions/habits';
import { Field } from '@/components/field';
import { FormMessages } from '@/components/form-messages';
import { SubmitButton } from '@/components/submit-button';
import { inputClass, linkClass } from '@/components/styles';
import { localIsoDate } from '@/lib/dates';
import { useT } from '#language';

const subscribeToNothing = () => () => {};

export type HabitChoice = { id: string; name: string };

// The start date defaults to the coach's device date. The first server render leaves it empty, as AssignForm does.
export function AssignHabitForm({ clientId, habits }: { clientId: string; habits: HabitChoice[] }) {
  const t = useT();
  const [state, formAction] = useActionState(assignHabit, null);
  const deviceToday = useSyncExternalStore(subscribeToNothing, () => localIsoDate(), () => '');
  const [chosenStart, setChosenStart] = useState<string | null>(null);

  if (habits.length === 0) {
    return (
      <p className="text-sm text-neutral-700">
        {t('Add a habit to your library first. ')}
        <Link href="/coach/habits" className={linkClass}>
          {t('Open the habit library')}
        </Link>
        .
      </p>
    );
  }
  return (
    <form action={formAction} className="space-y-4" noValidate>
      <input type="hidden" name="clientId" value={clientId} />
      <Field id="assign-habit" label={t('Habit')} error={state?.fieldErrors?.habitId}>
        <select id="assign-habit" name="habitId" defaultValue={state?.values?.habitId ?? ''} className={inputClass}>
          <option value="" disabled>
            {t('Choose a habit')}
          </option>
          {habits.map((habit) => (
            <option key={habit.id} value={habit.id}>
              {habit.name}
            </option>
          ))}
        </select>
      </Field>
      <Field id="assign-habit-start" label={t('Starts on')} error={state?.fieldErrors?.startsOn}>
        <input
          id="assign-habit-start"
          name="startsOn"
          type="date"
          value={chosenStart ?? state?.values?.startsOn ?? deviceToday}
          onChange={(event) => setChosenStart(event.target.value)}
          className={inputClass}
        />
      </Field>
      <Field id="assign-habit-end" label={t('Ends on (optional, blank means open)')} error={state?.fieldErrors?.endsOn}>
        <input id="assign-habit-end" name="endsOn" type="date" defaultValue={state?.values?.endsOn ?? ''} className={inputClass} />
      </Field>
      <FormMessages state={state} />
      <SubmitButton label={t('Assign habit')} pendingLabel={t('Assigning...')} />
    </form>
  );
}
