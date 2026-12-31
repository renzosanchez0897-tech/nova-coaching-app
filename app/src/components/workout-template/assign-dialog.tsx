'use client';

import { useActionState, useRef } from 'react';
import { assignWorkoutTemplate } from '@/app/_actions/workout-templates';
import { Field } from '@/components/field';
import { FormMessages } from '@/components/form-messages';
import { SubmitButton } from '@/components/submit-button';
import { inputClass, secondaryButtonClass } from '@/components/styles';
import { suggestedWeekdays, WEEKDAY_NAMES } from '@/lib/workout-templates';
import { useT } from '#language';

export type AssignableDay = { position: number; name: string };

// Gives the template to a client on a start date, for a number of weeks, with a weekday for each workout day. The client's
// workouts are copies, so editing the template later does not change them.
export function AssignDialog({
  templateId,
  templateName,
  days,
  roster,
  today,
  instance,
}: {
  templateId: string;
  templateName: string;
  days: AssignableDay[];
  roster: { id: string; name: string }[];
  today: string;
  // Tells two dialogs for the same template apart on one page (the saved banner and the card).
  instance?: string;
}) {
  const t = useT();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [state, formAction] = useActionState(assignWorkoutTemplate, null);
  const titleId = `assign-${instance ?? templateId}`;
  const weekdays = suggestedWeekdays(days.map((day) => day.position));

  return (
    <>
      <button type="button" onClick={() => dialogRef.current?.showModal()} className={secondaryButtonClass}>
        {t('Assign to client')}
      </button>
      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        className="m-auto w-[min(94vw,36rem)] rounded-lg border border-neutral-200 bg-white p-0 shadow-xl backdrop:bg-black/40"
      >
        <form action={formAction} className="space-y-5 p-5" noValidate>
          <input type="hidden" name="templateId" value={templateId} />
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 id={titleId} className="text-lg font-semibold text-neutral-900">
                {t('Assign {0}', templateName)}
              </h2>
              <p className="text-sm text-neutral-700">{t('The client gets a copy. Later edits to the template do not change it.')}</p>
            </div>
            <button type="button" onClick={() => dialogRef.current?.close()} aria-label={t('Close')} className={`${secondaryButtonClass} px-3`}>
              ×
            </button>
          </div>

          <Field id={`${titleId}-client`} label={t('Client')} error={state?.fieldErrors?.clientId}>
            <select id={`${titleId}-client`} name="clientId" defaultValue={roster[0]?.id ?? ''} className={inputClass}>
              {roster.map((client) => (
                <option key={client.id} value={client.id}>
                  {client.name}
                </option>
              ))}
            </select>
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field id={`${titleId}-start`} label={t('Start date')} error={state?.fieldErrors?.startDate}>
              <input id={`${titleId}-start`} name="startDate" type="date" defaultValue={state?.values?.startDate ?? today} className={inputClass} />
            </Field>
            <Field id={`${titleId}-weeks`} label={t('Number of weeks')} hint={t('From 1 to 12.')} error={state?.fieldErrors?.weeks}>
              <input id={`${titleId}-weeks`} name="weeks" type="number" min={1} max={12} defaultValue={state?.values?.weeks ?? '4'} className={inputClass} />
            </Field>
          </div>

          <fieldset className="space-y-3">
            <legend className="text-sm font-medium text-neutral-900">{t('Weekday for each workout day')}</legend>
            {days.length === 0 ? <p className="text-sm text-neutral-700">{t('This template has no workout days yet.')}</p> : null}
            {days.map((day, index) => (
              <Field key={day.position} id={`${titleId}-day-${day.position}`} label={day.name || t('Day {0}', day.position + 1)}>
                <select id={`${titleId}-day-${day.position}`} name={`weekday-${day.position}`} defaultValue={String(weekdays[index])} className={inputClass}>
                  <option value="">{t('Not scheduled')}</option>
                  {WEEKDAY_NAMES.map((weekday, value) => (
                    <option key={weekday} value={value}>
                      {t(weekday)}
                    </option>
                  ))}
                </select>
              </Field>
            ))}
          </fieldset>

          <FormMessages state={state} />
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => dialogRef.current?.close()} className={secondaryButtonClass}>
              {t('Close')}
            </button>
            <SubmitButton label={t('Assign')} pendingLabel={t('Assigning...')} />
          </div>
        </form>
      </dialog>
    </>
  );
}
