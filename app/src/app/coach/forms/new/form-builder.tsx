'use client';

import { useActionState } from 'react';
import { createForm } from '@/app/_actions/forms';
import { Field } from '@/components/field';
import { FormMessages } from '@/components/form-messages';
import { SubmitButton } from '@/components/submit-button';
import { cardClass, inputClass, sectionTitleClass } from '@/components/styles';
import { BUILDER_QUESTION_TYPES, FORM_LIMITS, FORM_TYPES, FORM_TYPE_LABELS, QUESTION_TYPE_LABELS } from '@/lib/forms';
import { useT } from '#language';

// The builder: a kind, a title, and up to six questions. The kind decides where the form shows for the client. A
// question's type decides which of its settings matter, so the settings sit under "Settings for this question".
export function FormBuilder() {
  const t = useT();
  const [state, formAction] = useActionState(createForm, null);
  const value = (name: string) => state?.values?.[name];

  return (
    <form action={formAction} className="space-y-6" noValidate>
      <div className={`${cardClass} space-y-4`}>
        <Field id="title" label={t('Title')} error={state?.fieldErrors?.title}>
          <input id="title" name="title" type="text" maxLength={FORM_LIMITS.title} defaultValue={value('title')} className={inputClass} />
        </Field>
        <Field
          id="type"
          label={t('Kind')}
          hint={t("A daily log shows on the client's Daily log page, a weekly check-in on their Check-in page, and a questionnaire on Today.")}
          error={state?.fieldErrors?.type}
        >
          <select id="type" name="type" defaultValue={value('type') ?? 'questionnaire'} className={inputClass}>
            {FORM_TYPES.map((type) => (
              <option key={type} value={type}>
                {t(FORM_TYPE_LABELS[type])}
              </option>
            ))}
          </select>
        </Field>
        <Field id="description" label={t('Description (optional)')} error={state?.fieldErrors?.description}>
          <input
            id="description"
            name="description"
            type="text"
            maxLength={FORM_LIMITS.description}
            defaultValue={value('description')}
            className={inputClass}
          />
        </Field>
      </div>

      <fieldset className="space-y-4">
        <legend className={sectionTitleClass}>{t('Questions')}</legend>
        <p className="text-sm text-neutral-700">{t('Up to six questions. Leave a question empty to skip it.')}</p>
        {Array.from({ length: FORM_LIMITS.questions }, (_, row) => {
          const error = state?.fieldErrors?.[`q${row}`];
          return (
            <div key={row} className={`${cardClass} space-y-3`}>
              <p className="font-medium text-neutral-900">{t('Question {0}', row + 1)}</p>
              {error ? (
                <p role="alert" className="text-sm text-red-700">
                  {t(error)}
                </p>
              ) : null}
              <Field id={`q${row}Label`} label={t('Question text')}>
                <input
                  id={`q${row}Label`}
                  name={`q${row}Label`}
                  type="text"
                  maxLength={FORM_LIMITS.label}
                  defaultValue={value(`q${row}Label`)}
                  className={inputClass}
                />
              </Field>
              <Field id={`q${row}Type`} label={t('Answer type')}>
                <select id={`q${row}Type`} name={`q${row}Type`} defaultValue={value(`q${row}Type`) ?? 'number'} className={inputClass}>
                  {BUILDER_QUESTION_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {t(QUESTION_TYPE_LABELS[type])}
                    </option>
                  ))}
                </select>
              </Field>
              <label className="flex items-center gap-2 text-sm text-neutral-800">
                <input type="checkbox" name={`q${row}Required`} defaultChecked={value(`q${row}Required`) === 'on'} />
                {t('Required')}
              </label>

              <details className="rounded-lg border border-neutral-200 p-3">
                <summary className="cursor-pointer text-sm font-medium text-neutral-800">{t('Settings for this question')}</summary>
                <div className="mt-3 space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <Field id={`q${row}Min`} label={t('Minimum (numbers, scales)')}>
                      <input
                        id={`q${row}Min`}
                        name={`q${row}Min`}
                        type="text"
                        inputMode="decimal"
                        defaultValue={value(`q${row}Min`)}
                        className={inputClass}
                      />
                    </Field>
                    <Field id={`q${row}Max`} label={t('Maximum (numbers, scales)')} hint={t('A scale with no bounds runs from 1 to 10.')}>
                      <input
                        id={`q${row}Max`}
                        name={`q${row}Max`}
                        type="text"
                        inputMode="decimal"
                        defaultValue={value(`q${row}Max`)}
                        className={inputClass}
                      />
                    </Field>
                  </div>
                  <Field id={`q${row}Unit`} label={t('Unit (optional, for example kg)')}>
                    <input id={`q${row}Unit`} name={`q${row}Unit`} type="text" maxLength={12} defaultValue={value(`q${row}Unit`)} className={inputClass} />
                  </Field>
                  <Field id={`q${row}Options`} label={t('Options (choose one or several), or spots for photos and videos, separated by commas')}>
                    <input id={`q${row}Options`} name={`q${row}Options`} type="text" defaultValue={value(`q${row}Options`)} className={inputClass} />
                  </Field>
                  <div className="grid grid-cols-2 gap-3">
                    <Field id={`q${row}LabelA`} label={t('First label (two numbers)')} hint={t('For example Systolic.')}>
                      <input
                        id={`q${row}LabelA`}
                        name={`q${row}LabelA`}
                        type="text"
                        maxLength={FORM_LIMITS.pairLabel}
                        defaultValue={value(`q${row}LabelA`)}
                        className={inputClass}
                      />
                    </Field>
                    <Field id={`q${row}LabelB`} label={t('Second label (two numbers)')} hint={t('For example Diastolic.')}>
                      <input
                        id={`q${row}LabelB`}
                        name={`q${row}LabelB`}
                        type="text"
                        maxLength={FORM_LIMITS.pairLabel}
                        defaultValue={value(`q${row}LabelB`)}
                        className={inputClass}
                      />
                    </Field>
                  </div>
                  <Field id={`q${row}Prompt`} label={t('Note prompt (number with a note)')} hint={t('For example How did it feel?')}>
                    <input
                      id={`q${row}Prompt`}
                      name={`q${row}Prompt`}
                      type="text"
                      maxLength={FORM_LIMITS.notePrompt}
                      defaultValue={value(`q${row}Prompt`)}
                      className={inputClass}
                    />
                  </Field>
                  <label className="flex items-center gap-2 text-sm text-neutral-800">
                    <input type="checkbox" name={`q${row}Multiline`} defaultChecked={value(`q${row}Multiline`) === 'on'} />
                    {t('Text: allow several lines')}
                  </label>
                  <Field id={`q${row}PhotoCount`} label={t('Photos or videos required (photo and video questions, 0 for none)')}>
                    <input id={`q${row}PhotoCount`} name={`q${row}PhotoCount`} type="text" inputMode="numeric" defaultValue={value(`q${row}PhotoCount`)} className={inputClass} />
                  </Field>
                  <Field id={`q${row}Captions`} label={t('Captions (photo and video questions)')}>
                    <select id={`q${row}Captions`} name={`q${row}Captions`} defaultValue={value(`q${row}Captions`) ?? 'off'} className={inputClass}>
                      <option value="off">{t('Off')}</option>
                      <option value="optional">{t('Optional')}</option>
                      <option value="required">{t('Required')}</option>
                    </select>
                  </Field>
                  <Field id={`q${row}Stars`} label={t('Stars (1 to 10, default 5)')}>
                    <input
                      id={`q${row}Stars`}
                      name={`q${row}Stars`}
                      type="text"
                      inputMode="numeric"
                      defaultValue={value(`q${row}Stars`)}
                      className={inputClass}
                    />
                  </Field>
                </div>
              </details>
            </div>
          );
        })}
      </fieldset>

      <FormMessages state={state} />
      <SubmitButton label={t('Save form')} pendingLabel={t('Saving...')} />
    </form>
  );
}
