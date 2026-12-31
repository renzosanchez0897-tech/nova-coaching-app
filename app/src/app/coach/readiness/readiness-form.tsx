'use client';

import { useActionState } from 'react';
import { saveReadinessSettings } from '@/app/_actions/readiness';
import { FormMessages } from '@/components/form-messages';
import { SubmitButton } from '@/components/submit-button';
import { cardClass, inputClass } from '@/components/styles';
import { APP_NAME_MAX, INTAKE_DECISIONS, INTAKE_DECISION_LABELS, WELCOME_MAX } from '@/lib/readiness';
import { useT } from '#language';

// The owner's settings. The values are the saved ones; after an error the typed values stay, because the form is not reset.

export type ReadinessFormProps = {
  appName: string;
  welcomeMessage: string;
  intakeDecision: string;
};

export function ReadinessForm({ appName, welcomeMessage, intakeDecision }: ReadinessFormProps) {
  const t = useT();
  const [state, formAction] = useActionState(saveReadinessSettings, null);
  const errors = state?.fieldErrors ?? {};

  return (
    <form action={formAction} className={`${cardClass} space-y-4`}>
      <div>
        <label htmlFor="app_name" className="block text-sm font-medium text-neutral-900">
          {t('App name')}
        </label>
        <input
          id="app_name"
          name="app_name"
          defaultValue={appName}
          maxLength={APP_NAME_MAX}
          aria-invalid={errors.app_name ? true : undefined}
          aria-describedby={errors.app_name ? 'app_name-error' : undefined}
          className={inputClass}
        />
        <p className="mt-1 text-sm text-neutral-700">{t('Shown to your clients in the app. Up to {0} characters.', APP_NAME_MAX)}</p>
        {errors.app_name ? (
          <p id="app_name-error" role="alert" className="mt-1 text-sm text-red-800">
            {t(errors.app_name)}
          </p>
        ) : null}
      </div>

      <div>
        <label htmlFor="welcome_message" className="block text-sm font-medium text-neutral-900">
          {t('Welcome message')}
        </label>
        <textarea
          id="welcome_message"
          name="welcome_message"
          rows={6}
          defaultValue={welcomeMessage}
          maxLength={WELCOME_MAX}
          aria-invalid={errors.welcome_message ? true : undefined}
          aria-describedby={errors.welcome_message ? 'welcome_message-error' : undefined}
          className={inputClass}
        />
        <p className="mt-1 text-sm text-neutral-700">{t('The first thing a new client reads. Up to {0} characters.', WELCOME_MAX)}</p>
        {errors.welcome_message ? (
          <p id="welcome_message-error" role="alert" className="mt-1 text-sm text-red-800">
            {t(errors.welcome_message)}
          </p>
        ) : null}
      </div>

      <div>
        <label htmlFor="intake_decision" className="block text-sm font-medium text-neutral-900">
          {t('Intake for existing clients')}
        </label>
        <select
          id="intake_decision"
          name="intake_decision"
          defaultValue={intakeDecision}
          aria-invalid={errors.intake_decision ? true : undefined}
          aria-describedby={errors.intake_decision ? 'intake_decision-error' : undefined}
          className={inputClass}
        >
          <option value="">{t('Choose one')}</option>
          {INTAKE_DECISIONS.map((decision) => (
            <option key={decision} value={decision}>
              {t(INTAKE_DECISION_LABELS[decision])}
            </option>
          ))}
        </select>
        {errors.intake_decision ? (
          <p id="intake_decision-error" role="alert" className="mt-1 text-sm text-red-800">
            {t(errors.intake_decision)}
          </p>
        ) : null}
      </div>

      <SubmitButton label={t('Save settings')} pendingLabel={t('Saving...')} />
      <FormMessages state={state} />
    </form>
  );
}
