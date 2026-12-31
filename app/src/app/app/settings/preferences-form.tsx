'use client';

import { useActionState } from 'react';
import { savePreferences } from '../_actions/settings';
import { Field } from '@/components/field';
import { FormMessages } from '@/components/form-messages';
import { SubmitButton } from '@/components/submit-button';
import { inputClass } from '@/components/styles';
import { reminderSlots, REMINDER_FOLLOW_COACH, REMINDER_NONE } from '@/lib/client-settings';
import type { FormState } from '@/lib/form-state';
import { useT } from '#language';

export type PreferenceValues = {
  weight_unit: string;
  body_unit: string;
  temperature_unit: string;
  distance_unit: string;
  workout_weight_unit: string;
  show_todo_count: boolean;
  league_opt_out: boolean;
  daily_log_reminder: string;
};

// Units and features. A minor is never in the league, so the league choice is shown but cannot be changed for them.
export function PreferencesForm({ prefs, adult }: { prefs: PreferenceValues; adult: boolean }) {
  const t = useT();
  const [state, formAction] = useActionState<FormState, FormData>(savePreferences, null);
  const values = state?.values;
  return (
    <form action={formAction} className="space-y-4" noValidate>
      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-semibold text-neutral-900">{t('Units')}</legend>
        <Field id="weight-unit" label={t('Weight')} error={state?.fieldErrors?.weightUnit}>
          <select id="weight-unit" name="weightUnit" defaultValue={values?.weightUnit ?? prefs.weight_unit} className={inputClass}>
            <option value="kg">kg</option>
            <option value="lb">lb</option>
          </select>
        </Field>
        <Field id="body-unit" label={t('Body measurements')} error={state?.fieldErrors?.bodyUnit}>
          <select id="body-unit" name="bodyUnit" defaultValue={values?.bodyUnit ?? prefs.body_unit} className={inputClass}>
            <option value="cm">cm</option>
            <option value="in">in</option>
          </select>
        </Field>
        <Field id="temperature-unit" label={t('Temperature')} error={state?.fieldErrors?.temperatureUnit}>
          <select id="temperature-unit" name="temperatureUnit" defaultValue={values?.temperatureUnit ?? prefs.temperature_unit} className={inputClass}>
            <option value="c">°C</option>
            <option value="f">°F</option>
          </select>
        </Field>
        <Field id="distance-unit" label={t('Distance')} error={state?.fieldErrors?.distanceUnit}>
          <select id="distance-unit" name="distanceUnit" defaultValue={values?.distanceUnit ?? prefs.distance_unit} className={inputClass}>
            <option value="km">km</option>
            <option value="mi">mi</option>
          </select>
        </Field>
        <Field id="workout-weight-unit" label={t('Workout weight')} error={state?.fieldErrors?.workoutWeightUnit}>
          <select id="workout-weight-unit" name="workoutWeightUnit" defaultValue={values?.workoutWeightUnit ?? prefs.workout_weight_unit} className={inputClass}>
            <option value="kg">kg</option>
            <option value="lb">lb</option>
          </select>
        </Field>
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="mb-2 text-sm font-semibold text-neutral-900">{t('Features')}</legend>
        <label className="flex min-h-11 items-center gap-3 text-sm text-neutral-800">
          <input
            type="checkbox"
            name="leagueOptOut"
            defaultChecked={values ? values.leagueOptOut === 'on' : prefs.league_opt_out}
            disabled={!adult}
            className="size-5"
          />
          {t('Leave the Performance League (hides you from rankings)')}
        </label>
        {adult ? null : <p className="text-sm text-neutral-600">{t('Clients under 18 are not in the league.')}</p>}
        <Field
          id="daily-log-reminder"
          label={t('Daily log reminder')}
          error={state?.fieldErrors?.dailyLogReminder}
          hint={t("Choose a time, or follow your coach's setting.")}
        >
          <select id="daily-log-reminder" name="dailyLogReminder" defaultValue={values?.dailyLogReminder ?? prefs.daily_log_reminder} className={inputClass}>
            <option value={REMINDER_FOLLOW_COACH}>{t('Follow my coach')}</option>
            <option value={REMINDER_NONE}>{t('No reminder')}</option>
            {reminderSlots().map((slot) => (
              <option key={slot} value={slot}>
                {t(slot)}
              </option>
            ))}
          </select>
        </Field>
      </fieldset>

      <FormMessages state={state} />
      <SubmitButton label={t('Save settings')} pendingLabel={t('Saving...')} />
    </form>
  );
}
