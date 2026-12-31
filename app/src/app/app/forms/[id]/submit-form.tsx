'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import { submitForm } from '@/app/_actions/forms';
import { Field } from '@/components/field';
import { FormMessages } from '@/components/form-messages';
import { SubmitButton } from '@/components/submit-button';
import { buttonClass, inputClass, secondaryButtonClass } from '@/components/styles';
import { MediaField } from '@/components/media-field';
import { FORM_LIMITS, type QuestionType } from '@/lib/forms';
import { OPINION_LABELS } from '@/lib/field-types';
import type { FormState } from '@/lib/form-state';
import { useT } from '#language';

export type SubmitQuestion = {
  id: string;
  type: QuestionType;
  label: string;
  required: boolean;
  options: string[];
  unit: string | null;
  min: number | null;
  max: number | null;
  config: Record<string, unknown>;
};

// Renders the assigned form. Every field is named a_<question id> (a second or third field for the two-part types),
// which is what submitForm reads.
// The answers shown when the form opens are the saved ones for that day (initial), or what was typed when a try failed.
export type AnswerValues = Record<string, string | string[]>;

// With `stepped`, one question shows at a time, with Back and Next. The other questions stay in the form, hidden, so
// every answer is still sent. A failed check jumps to the first question that has an error. Each move puts the cursor
// in the question now shown, so typing goes there (before, it stayed on the button, and Tab then reached Sign out).
export function SubmitFormForm({
  formId,
  forDate,
  questions,
  initial = {},
  stepped = false,
}: {
  formId: string;
  forDate: string;
  questions: SubmitQuestion[];
  initial?: AnswerValues;
  stepped?: boolean;
}) {
  const t = useT();
  const [state, formAction] = useActionState(submitForm, null);
  const [step, setStep] = useState(0);
  // Counts the moves between questions, so the cursor follows a move but not the first showing of the form.
  const [moves, setMoves] = useState(0);
  const steps = useRef<HTMLDivElement>(null);
  const values: AnswerValues = state?.values ?? initial;
  const last = questions.length - 1;

  function goTo(next: number) {
    setStep(Math.min(last, Math.max(0, next)));
    setMoves((count) => count + 1);
  }

  // A new result from the server (a failed check) moves the form to its first question with an error.
  const [seenState, setSeenState] = useState(state);
  if (state !== seenState) {
    setSeenState(state);
    const failed = questions.findIndex((question) => state?.fieldErrors?.[question.id]);
    if (failed >= 0) {
      setStep(failed);
      setMoves((count) => count + 1);
    }
  }

  useEffect(() => {
    if (!stepped || moves === 0) return;
    const field = steps.current?.querySelector<HTMLElement>(
      `[data-step="${step}"] :is(input:not([type="hidden"]), textarea, select)`,
    );
    field?.focus();
  }, [stepped, moves, step]);

  if (!stepped) {
    return (
      <form action={formAction} className="space-y-5" noValidate>
        <input type="hidden" name="formId" value={formId} />
        <input type="hidden" name="forDate" value={forDate} />
        {questions.map((question) => (
          <QuestionField key={question.id} question={question} state={state} values={values} />
        ))}
        <FormMessages state={state} />
        <SubmitButton label={t('Send answers')} pendingLabel={t('Sending...')} />
      </form>
    );
  }

  return (
    <form action={formAction} className="space-y-5" noValidate>
      <input type="hidden" name="formId" value={formId} />
      <input type="hidden" name="forDate" value={forDate} />
      <div className="space-y-2">
        <p aria-live="polite" className="text-sm font-medium text-neutral-800">
          {t('Question {0} of {1}', step + 1, questions.length)}
        </p>
        <div className="h-2 w-full overflow-hidden rounded-full bg-neutral-200" aria-hidden="true">
          <div className="h-2 rounded-full bg-primary transition-all" style={{ width: `${((step + 1) / questions.length) * 100}%` }} />
        </div>
      </div>
      <div ref={steps}>
        {questions.map((question, index) => (
          <div key={question.id} data-step={index} hidden={index !== step} className="space-y-5">
            <QuestionField question={question} state={state} values={values} />
          </div>
        ))}
      </div>
      <FormMessages state={state} />
      <div className="flex flex-wrap justify-between gap-3">
        <button
          type="button"
          data-view-ok
          onClick={() => goTo(step - 1)}
          disabled={step === 0}
          className={`${secondaryButtonClass} min-h-11 disabled:opacity-50`}
        >
          {t('Back|button')}
        </button>
        {step < last ? (
          <button type="button" data-view-ok onClick={() => goTo(step + 1)} className={`${buttonClass} min-h-11`}>
            {t('Next')}
          </button>
        ) : (
          <SubmitButton label={t('Send answers')} pendingLabel={t('Sending...')} />
        )}
      </div>
    </form>
  );
}

// One question as the client sees it. The check-in builder's preview draws the same field inside a disabled fieldset.
export function QuestionField({ question, state, values }: { question: SubmitQuestion; state: FormState; values: AnswerValues }) {
  const t = useT();
  const name = `a_${question.id}`;
  const error = state?.fieldErrors?.[question.id];
  const label = question.unit ? `${question.label} (${question.unit})` : question.label;
  const common = { name, id: name, 'aria-required': question.required } as const;
  const settings = question.config;

  switch (question.type) {
    case 'number':
      return (
        <Field id={name} label={label} error={error} hint={t.maybe(rangeHint(question))}>
          <input {...common} type="number" step="any" min={question.min ?? undefined} max={question.max ?? undefined} defaultValue={values[name]} className={inputClass} />
        </Field>
      );
    case 'number_pair': {
      const first = `${name}_first`;
      const second = `${name}_second`;
      const firstLabel = textSetting(settings.firstLabel, 'First');
      const secondLabel = textSetting(settings.secondLabel, 'Second');
      return (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-neutral-800">
            {label}
            {question.required ? ` ${t('(required)')}` : ''}
          </legend>
          {error ? (
            <p role="alert" className="text-sm text-red-700">
              {t(error)}
            </p>
          ) : null}
          <div className="grid grid-cols-2 gap-3">
            <Field id={first} label={t(firstLabel)}>
              <input id={first} name={first} type="number" step="any" defaultValue={values[first]} className={inputClass} />
            </Field>
            <Field id={second} label={t(secondLabel)}>
              <input id={second} name={second} type="number" step="any" defaultValue={values[second]} className={inputClass} />
            </Field>
          </div>
        </fieldset>
      );
    }
    case 'number_note': {
      const note = `${name}_note`;
      return (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-neutral-800">
            {label}
            {question.required ? ` ${t('(required)')}` : ''}
          </legend>
          {error ? (
            <p role="alert" className="text-sm text-red-700">
              {t(error)}
            </p>
          ) : null}
          <input {...common} type="number" step="any" min={question.min ?? undefined} max={question.max ?? undefined} defaultValue={values[name]} className={inputClass} />
          <Field id={note} label={t(textSetting(settings.notePrompt, 'Add a note'))}>
            <textarea id={note} name={note} rows={2} maxLength={500} defaultValue={values[note]} className={inputClass} />
          </Field>
        </fieldset>
      );
    }
    case 'text':
      if (settings.multiline === true) {
        return (
          <Field id={name} label={label} error={error}>
            <textarea {...common} rows={4} maxLength={FORM_LIMITS.longText} defaultValue={values[name]} className={inputClass} />
          </Field>
        );
      }
      return (
        <Field id={name} label={label} error={error}>
          <input {...common} type="text" maxLength={FORM_LIMITS.longText} defaultValue={values[name]} className={inputClass} />
        </Field>
      );
    case 'yes_no':
      return (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-neutral-800">
            {label}
            {question.required ? ` ${t('(required)')}` : ''}
          </legend>
          {error ? (
            <p role="alert" className="text-sm text-red-700">
              {t(error)}
            </p>
          ) : null}
          <label className="flex items-center gap-2 text-sm text-neutral-900">
            <input type="radio" name={name} value="yes" defaultChecked={values[name] === 'yes'} />
            {t('Yes')}
          </label>
          <label className="flex items-center gap-2 text-sm text-neutral-900">
            <input type="radio" name={name} value="no" defaultChecked={values[name] === 'no'} />
            {t('No')}
          </label>
        </fieldset>
      );
    case 'scale': {
      const min = question.min ?? 1;
      const max = question.max ?? 10;
      return (
        <Field id={name} label={label} error={error} hint={t('From {0} to {1}.', min, max)}>
          <select {...common} defaultValue={values[name] ?? ''} className={inputClass}>
            <option value="">{t('Choose')}</option>
            {range(min, max).map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </Field>
      );
    }
    case 'star_rating': {
      const stars = typeof settings.stars === 'number' ? settings.stars : 5;
      return (
        <Field id={name} label={label} error={error} hint={t('From 1 to {0} stars.', stars)}>
          <select {...common} defaultValue={values[name] ?? ''} className={inputClass}>
            <option value="">{t('Choose')}</option>
            {range(1, stars).map((value) => (
              <option key={value} value={value}>
                {t('{0} of {1}', value, stars)}
              </option>
            ))}
          </select>
        </Field>
      );
    }
    case 'opinion':
      return (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-neutral-800">
            {label}
            {question.required ? ` ${t('(required)')}` : ''}
          </legend>
          {error ? (
            <p role="alert" className="text-sm text-red-700">
              {t(error)}
            </p>
          ) : null}
          {OPINION_LABELS.map((option, index) => (
            <label key={option} className="flex items-center gap-2 text-sm text-neutral-900">
              <input type="radio" name={name} value={index + 1} defaultChecked={values[name] === String(index + 1)} />
              {t(option)}
            </label>
          ))}
        </fieldset>
      );
    case 'rating': {
      const choices = question.min === null || question.max === null ? [] : range(question.min, question.max);
      return (
        <Field id={name} label={label} error={error} hint={t.maybe(rangeHint(question))}>
          <select {...common} defaultValue={values[name] ?? ''} className={inputClass}>
            <option value="">{t('Choose')}</option>
            {choices.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </Field>
      );
    }
    case 'short_text':
      return (
        <Field id={name} label={label} error={error}>
          <input {...common} type="text" maxLength={FORM_LIMITS.shortText} defaultValue={values[name]} className={inputClass} />
        </Field>
      );
    case 'long_text':
      return (
        <Field id={name} label={label} error={error}>
          <textarea {...common} rows={4} maxLength={FORM_LIMITS.longText} defaultValue={values[name]} className={inputClass} />
        </Field>
      );
    case 'date':
      return (
        <Field id={name} label={label} error={error}>
          <input {...common} type="date" defaultValue={values[name]} className={inputClass} />
        </Field>
      );
    case 'photo':
    case 'video': {
      const captions = settings.captions === 'optional' || settings.captions === 'required' ? settings.captions : 'off';
      const count = typeof settings.count === 'number' ? settings.count : 0;
      return (
        <MediaField
          name={name}
          questionId={question.id}
          kind={question.type === 'video' ? 'video' : 'photo'}
          label={label}
          required={question.required}
          spots={question.options}
          captions={captions}
          count={count}
          initial={typeof values[name] === 'string' ? (values[name] as string) : ''}
          error={error}
        />
      );
    }
    case 'single_choice':
      return (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-neutral-800">
            {label}
            {question.required ? ` ${t('(required)')}` : ''}
          </legend>
          {error ? (
            <p role="alert" className="text-sm text-red-700">
              {t(error)}
            </p>
          ) : null}
          {question.options.map((option) => (
            <label key={option} className="flex items-center gap-2 text-sm text-neutral-900">
              <input type="radio" name={name} value={option} defaultChecked={values[name] === option} />
              {t(option)}
            </label>
          ))}
        </fieldset>
      );
    case 'multiple_choice':
      return (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-neutral-800">
            {label}
            {question.required ? ` ${t('(required)')}` : ''}
          </legend>
          {error ? (
            <p role="alert" className="text-sm text-red-700">
              {t(error)}
            </p>
          ) : null}
          {question.options.map((option) => (
            <label key={option} className="flex items-center gap-2 text-sm text-neutral-900">
              <input type="checkbox" name={name} value={option} defaultChecked={Array.isArray(values[name]) && values[name].includes(option)} />
              {t(option)}
            </label>
          ))}
        </fieldset>
      );
    default:
      return null;
  }
}

function textSetting(value: unknown, fallback: string): string {
  return typeof value === 'string' && value !== '' ? value : fallback;
}

function rangeHint(question: SubmitQuestion): string | undefined {
  if (question.min === null && question.max === null) return undefined;
  return `From ${question.min ?? '-'} to ${question.max ?? '-'}${question.unit ? ` ${question.unit}` : ''}.`;
}

function range(min: number, max: number): number[] {
  return Array.from({ length: max - min + 1 }, (_, index) => min + index);
}
