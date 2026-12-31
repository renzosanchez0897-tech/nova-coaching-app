'use client';

import { useActionState } from 'react';
import { saveCheckInSchedule, saveDailyLogTrackers, saveProfile, saveProgramPhase, saveStepGoal, saveTags } from '@/app/_actions/workspace';
import { TRACKER_LABELS, TRACKERS, type Tracker } from '@/lib/daily-log-trackers';
import { Field } from '@/components/field';
import { FormMessages } from '@/components/form-messages';
import { SubmitButton } from '@/components/submit-button';
import { cardClass, inputClass } from '@/components/styles';
import { useT } from '#language';

// The coach's edits on the overview: the name and email, the step goal, the check-in schedule, the Daily Log trackers,
// the tags, and the program phase.

export function ProfileForm({ clientId, name, email, invited }: { clientId: string; name: string; email: string | null; invited: boolean }) {
  const t = useT();
  const [state, formAction] = useActionState(saveProfile, null);
  return (
    <form action={formAction} className={`${cardClass} space-y-4`} noValidate>
      <input type="hidden" name="clientId" value={clientId} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="profile-name" label={t('Name')}>
          <input id="profile-name" name="name" type="text" required maxLength={80} defaultValue={state?.values?.name ?? name} className={inputClass} />
        </Field>
        <Field id="profile-email" label={t('Contact email (optional)')} hint={invited ? t('The client must join with this email.') : undefined}>
          <input
            id="profile-email"
            name="contactEmail"
            type="email"
            maxLength={200}
            defaultValue={state?.values?.contactEmail ?? email ?? ''}
            className={inputClass}
          />
        </Field>
      </div>
      <FormMessages state={state} />
      <SubmitButton label={t('Save details')} pendingLabel={t('Saving...')} />
    </form>
  );
}

// The daily step goal the client sees on Today. 10,000 unless the coach changes it.
export function StepGoalForm({ clientId, goal }: { clientId: string; goal: number }) {
  const t = useT();
  const [state, formAction] = useActionState(saveStepGoal, null);
  return (
    <form action={formAction} className={`${cardClass} space-y-4`} noValidate>
      <input type="hidden" name="clientId" value={clientId} />
      <Field id="step-goal" label={t('Daily step goal')} hint={t('From 1,000 to 100,000 steps. The client sees it on Today.')}>
        <input
          id="step-goal"
          name="goal"
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          maxLength={6}
          defaultValue={state?.values?.goal ?? String(goal)}
          className={inputClass}
        />
      </Field>
      <FormMessages state={state} />
      <SubmitButton label={t('Save goal')} pendingLabel={t('Saving...')} />
    </form>
  );
}

const WEEKDAYS = [
  ['mon', 'Monday'],
  ['tue', 'Tuesday'],
  ['wed', 'Wednesday'],
  ['thu', 'Thursday'],
  ['fri', 'Friday'],
  ['sat', 'Saturday'],
  ['sun', 'Sunday'],
] as const;

// Check-In Day and Frequency, and the optional Check-Ins Start date. "No check-ins" keeps the day for later.
export function CheckInScheduleForm({
  clientId,
  enabled,
  day,
  everyWeeks,
  startOn,
}: {
  clientId: string;
  enabled: boolean;
  day: string | null;
  everyWeeks: number | null;
  startOn: string | null;
}) {
  const t = useT();
  const [state, formAction] = useActionState(saveCheckInSchedule, null);
  const frequency = state?.values?.frequency ?? (enabled ? String(everyWeeks ?? 1) : 'off');
  return (
    <form action={formAction} className={`${cardClass} space-y-4`} noValidate>
      <input type="hidden" name="clientId" value={clientId} />
      <h3 className="font-semibold text-neutral-900">{t('Check-ins')}</h3>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id="checkin-frequency" label={t('Frequency')}>
          <select id="checkin-frequency" name="frequency" defaultValue={frequency} className={inputClass}>
            <option value="1">{t('Weekly')}</option>
            <option value="2">{t('Bi-weekly')}</option>
            <option value="3">{t('Every 3 weeks')}</option>
            <option value="4">{t('Every 4 weeks')}</option>
            <option value="off">{t('No check-ins')}</option>
          </select>
        </Field>
        <Field id="checkin-day" label={t('Check-in day')}>
          <select id="checkin-day" name="day" defaultValue={state?.values?.day ?? day ?? 'mon'} className={inputClass}>
            {WEEKDAYS.map(([value, label]) => (
              <option key={value} value={value}>
                {t(label)}
              </option>
            ))}
          </select>
        </Field>
        <Field id="checkin-start" label={t('Check-ins start (optional)')} hint={t('No check-in is due before this day.')}>
          <input id="checkin-start" name="startOn" type="date" defaultValue={state?.values?.startOn ?? startOn ?? ''} className={inputClass} />
        </Field>
      </div>
      <FormMessages state={state} />
      <SubmitButton label={t('Save check-ins')} pendingLabel={t('Saving...')} />
    </form>
  );
}

// Which trackers the client sees in the Daily Log. Notes are always shown.
export function DailyLogTrackersForm({ clientId, trackers }: { clientId: string; trackers: Tracker[] }) {
  const t = useT();
  const [state, formAction] = useActionState(saveDailyLogTrackers, null);
  const on = new Set(trackers);
  return (
    <form action={formAction} className={`${cardClass} space-y-4`} noValidate>
      <input type="hidden" name="clientId" value={clientId} />
      <fieldset>
        <legend className="font-semibold text-neutral-900">{t('Daily Log trackers')}</legend>
        <p className="text-sm text-neutral-700">{t('What the client fills in each day. Notes are always shown.')}</p>
        <div className="mt-3 grid gap-x-4 gap-y-1 sm:grid-cols-3">
          {TRACKERS.map((tracker) => (
            <label key={tracker} className="flex min-h-11 items-center gap-3 text-neutral-900">
              <input type="checkbox" name="trackers" value={tracker} defaultChecked={on.has(tracker)} className="h-5 w-5 accent-primary" />
              {t(TRACKER_LABELS[tracker])}
            </label>
          ))}
        </div>
      </fieldset>
      <FormMessages state={state} />
      <SubmitButton label={t('Save trackers')} pendingLabel={t('Saving...')} />
    </form>
  );
}

export function TagsForm({ clientId, tags }: { clientId: string; tags: string[] }) {
  const t = useT();
  const [state, formAction] = useActionState(saveTags, null);
  return (
    <form action={formAction} className={`${cardClass} space-y-4`} noValidate>
      <input type="hidden" name="clientId" value={clientId} />
      <Field id="client-tags" label={t('Tags (up to ten, separated by commas)')} hint={t('Only coaches see tags.')}>
        <input id="client-tags" name="tags" type="text" defaultValue={state?.values?.tags ?? tags.join(', ')} className={inputClass} />
      </Field>
      <FormMessages state={state} />
      <SubmitButton label={t('Save tags')} pendingLabel={t('Saving...')} />
    </form>
  );
}

export function ProgramPhaseForm({
  clientId,
  phases,
  currentId,
}: {
  clientId: string;
  phases: { id: string; name: string }[];
  currentId: string | null;
}) {
  const t = useT();
  const [state, formAction] = useActionState(saveProgramPhase, null);
  return (
    <form action={formAction} className={`${cardClass} space-y-4`} noValidate>
      <input type="hidden" name="clientId" value={clientId} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="program-phase" label={t('Program phase')}>
          <select id="program-phase" name="phaseId" defaultValue={currentId ?? ''} className={inputClass}>
            <option value="">{t('No phase')}</option>
            {phases.map((phase) => (
              <option key={phase.id} value={phase.id}>
                {t(phase.name)}
              </option>
            ))}
          </select>
        </Field>
        <Field id="program-phase-note" label={t('Note (optional)')} hint={t('Kept in the phase history.')}>
          <input id="program-phase-note" name="note" type="text" maxLength={300} className={inputClass} />
        </Field>
      </div>
      <FormMessages state={state} />
      <SubmitButton label={t('Move to this phase')} pendingLabel={t('Saving...')} />
    </form>
  );
}
