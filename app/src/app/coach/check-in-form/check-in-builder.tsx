'use client';

import { useActionState, useState } from 'react';
import { publishCheckInForm } from '@/app/_actions/check-in-form';
import { QuestionField, type SubmitQuestion } from '@/app/app/forms/[id]/submit-form';
import { Field } from '@/components/field';
import { FormMessages } from '@/components/form-messages';
import { SubmitButton } from '@/components/submit-button';
import { buttonClass, cardClass, inputClass, secondaryButtonClass, sectionTitleClass } from '@/components/styles';
import {
  BUILDER_QUESTION_TYPES,
  FORM_LIMITS,
  QUESTION_TYPE_LABELS,
  parseOptions,
  type BuilderRow,
  type QuestionType,
} from '@/lib/forms';
import { useT } from '#language';

const STEPS = ['Questions', 'Preview', 'Review'] as const;

function blankRow(): BuilderRow {
  return { label: '', type: 'number', required: false, min: '', max: '', unit: '', options: '', labelA: '', labelB: '', prompt: '', multiline: false, stars: '', photoCount: '', captions: 'off' };
}

// Three steps: the questions, a preview drawn with the client's own fields, and a review before the new version is published.
export function CheckInBuilder({ initial, version, clientCount }: { initial: BuilderRow[]; version: number; clientCount: number }) {
  const t = useT();
  const [rows, setRows] = useState<BuilderRow[]>(initial.length > 0 ? initial : [blankRow()]);
  const [step, setStep] = useState<0 | 1 | 2>(0);
  const [state, formAction] = useActionState(publishCheckInForm, null);
  const filled = rows.map((row, index) => ({ row, index })).filter(({ row }) => row.label.trim() !== '');

  function update(index: number, patch: Partial<BuilderRow>) {
    setRows((current) => current.map((row, position) => (position === index ? { ...row, ...patch } : row)));
  }

  return (
    <div className="space-y-6">
      <nav aria-label={t('Steps')} className="flex flex-wrap gap-2 text-sm">
        {STEPS.map((name, index) => (
          <button
            key={name}
            type="button"
            aria-current={index === step ? 'step' : undefined}
            onClick={() => setStep(index as 0 | 1 | 2)}
            className={`min-h-11 rounded-full border px-4 ${index === step ? 'border-primary bg-primary-soft font-medium text-primary' : 'border-neutral-300 text-neutral-800'}`}
          >
            {index + 1}. {t(name)}
          </button>
        ))}
      </nav>

      {step === 0 ? (
        <section className="space-y-4" aria-labelledby="questions-title">
          <div>
            <h2 id="questions-title" className={sectionTitleClass}>
              {t('Questions')}
            </h2>
            <p className="text-sm text-neutral-700">
              {t('Version {0} is in use by {1} {2}. Publishing makes a new version.', version, clientCount, clientCount === 1 ? t('client') : t('clients'))}
            </p>
          </div>
          {rows.map((row, index) => (
            <div key={index} className={`${cardClass} space-y-3`}>
              <div className="flex items-center justify-between gap-2">
                <p className="font-medium text-neutral-900">{t('Question {0}', index + 1)}</p>
                {rows.length > 1 ? (
                  <button type="button" onClick={() => setRows((current) => current.filter((_, position) => position !== index))} className={`${secondaryButtonClass} min-h-11`}>
                    {t('Remove')}
                  </button>
                ) : null}
              </div>
              {state?.fieldErrors?.[`q${index}`] ? (
                <p role="alert" className="text-sm text-red-700">
                  {t(state.fieldErrors[`q${index}`])}
                </p>
              ) : null}
              <Field id={`q${index}Label`} label={t('Question text')}>
                <input id={`q${index}Label`} type="text" maxLength={FORM_LIMITS.label} value={row.label} onChange={(event) => update(index, { label: event.target.value })} className={inputClass} />
              </Field>
              <Field id={`q${index}Type`} label={t('Answer type')}>
                <select id={`q${index}Type`} value={row.type} onChange={(event) => update(index, { type: event.target.value })} className={inputClass}>
                  {BUILDER_QUESTION_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {t(QUESTION_TYPE_LABELS[type])}
                    </option>
                  ))}
                </select>
              </Field>
              <label className="flex items-center gap-2 text-sm text-neutral-800">
                <input type="checkbox" checked={row.required} onChange={(event) => update(index, { required: event.target.checked })} />
                {t('Required')}
              </label>
              <details className="rounded-lg border border-neutral-200 p-3">
                <summary className="cursor-pointer text-sm font-medium text-neutral-800">{t('Settings for this question')}</summary>
                <div className="mt-3 grid grid-cols-2 gap-3">
                  <Field id={`q${index}Min`} label={t('Minimum (numbers, scales)')}>
                    <input id={`q${index}Min`} type="text" inputMode="decimal" value={row.min} onChange={(event) => update(index, { min: event.target.value })} className={inputClass} />
                  </Field>
                  <Field id={`q${index}Max`} label={t('Maximum (numbers, scales)')} hint={t('A scale with no bounds runs from 1 to 10.')}>
                    <input id={`q${index}Max`} type="text" inputMode="decimal" value={row.max} onChange={(event) => update(index, { max: event.target.value })} className={inputClass} />
                  </Field>
                  <Field id={`q${index}Unit`} label={t('Unit (optional)')}>
                    <input id={`q${index}Unit`} type="text" maxLength={12} value={row.unit} onChange={(event) => update(index, { unit: event.target.value })} className={inputClass} />
                  </Field>
                  <Field id={`q${index}Options`} label={t('Options, or spots for photos and videos, separated by commas')}>
                    <input id={`q${index}Options`} type="text" value={row.options} onChange={(event) => update(index, { options: event.target.value })} className={inputClass} />
                  </Field>
                  <Field id={`q${index}LabelA`} label={t('First label (two numbers)')}>
                    <input id={`q${index}LabelA`} type="text" maxLength={FORM_LIMITS.pairLabel} value={row.labelA} onChange={(event) => update(index, { labelA: event.target.value })} className={inputClass} />
                  </Field>
                  <Field id={`q${index}LabelB`} label={t('Second label (two numbers)')}>
                    <input id={`q${index}LabelB`} type="text" maxLength={FORM_LIMITS.pairLabel} value={row.labelB} onChange={(event) => update(index, { labelB: event.target.value })} className={inputClass} />
                  </Field>
                  <Field id={`q${index}Prompt`} label={t('Note prompt (number with a note)')}>
                    <input id={`q${index}Prompt`} type="text" maxLength={FORM_LIMITS.notePrompt} value={row.prompt} onChange={(event) => update(index, { prompt: event.target.value })} className={inputClass} />
                  </Field>
                  <Field id={`q${index}Stars`} label={t('Stars (1 to 10, default 5)')}>
                    <input id={`q${index}Stars`} type="text" inputMode="numeric" value={row.stars} onChange={(event) => update(index, { stars: event.target.value })} className={inputClass} />
                  </Field>
                  <Field id={`q${index}PhotoCount`} label={t('Photos or videos required (photo and video questions, 0 for none)')}>
                    <input id={`q${index}PhotoCount`} type="text" inputMode="numeric" value={row.photoCount} onChange={(event) => update(index, { photoCount: event.target.value })} className={inputClass} />
                  </Field>
                  <Field id={`q${index}Captions`} label={t('Captions (photo and video questions)')}>
                    <select id={`q${index}Captions`} value={row.captions} onChange={(event) => update(index, { captions: event.target.value })} className={inputClass}>
                      <option value="off">{t('Off')}</option>
                      <option value="optional">{t('Optional')}</option>
                      <option value="required">{t('Required')}</option>
                    </select>
                  </Field>
                  <label className="col-span-2 flex items-center gap-2 text-sm text-neutral-800">
                    <input type="checkbox" checked={row.multiline} onChange={(event) => update(index, { multiline: event.target.checked })} />
                    {t('Text: allow several lines')}
                  </label>
                </div>
              </details>
            </div>
          ))}
          {rows.length < FORM_LIMITS.questions ? (
            <button type="button" onClick={() => setRows((current) => [...current, blankRow()])} className={`${secondaryButtonClass} min-h-11`}>
              {t('Add a question')}
            </button>
          ) : null}
          <div className="flex justify-end">
            <button type="button" onClick={() => setStep(1)} className={`${buttonClass} min-h-11`}>
              {t('Continue to preview')}
            </button>
          </div>
        </section>
      ) : null}

      {step === 1 ? (
        <section className="space-y-4" aria-labelledby="preview-title">
          <div>
            <h2 id="preview-title" className={sectionTitleClass}>
              {t('Preview')}
            </h2>
            <p className="text-sm text-neutral-700">{t('This is the weekly check-in as a client sees it. Nothing here can be answered.')}</p>
          </div>
          <div className={cardClass}>
            {filled.length === 0 ? (
              <p className="text-neutral-700">{t('Add a question first.')}</p>
            ) : (
              <fieldset disabled className="space-y-5">
                {filled.map(({ row, index }) => (
                  <QuestionField key={index} question={previewOf(row, index)} state={null} values={{}} />
                ))}
              </fieldset>
            )}
          </div>
          <div className="flex flex-wrap justify-between gap-3">
            <button type="button" onClick={() => setStep(0)} className={`${secondaryButtonClass} min-h-11`}>
              {t('Back to questions')}
            </button>
            <button type="button" onClick={() => setStep(2)} className={`${buttonClass} min-h-11`} disabled={filled.length === 0}>
              {t('Continue to review')}
            </button>
          </div>
        </section>
      ) : null}

      {step === 2 ? (
        <section className="space-y-4" aria-labelledby="review-title">
          <div>
            <h2 id="review-title" className={sectionTitleClass}>
              {t('Review')}
            </h2>
            <p className="text-sm text-neutral-700">
              {t('Publishing makes version {0}. The {1} {2} on version {3} move to it. Answers already given stay as they were.', version + 1, clientCount, clientCount === 1 ? t('client') : t('clients'), version)}
            </p>
          </div>
          <ol className={`${cardClass} list-decimal space-y-2 pl-8 text-sm text-neutral-900`}>
            {filled.map(({ row, index }) => (
              <li key={index}>
                <span className="font-medium">{t(row.label)}</span>
                <span className="block text-neutral-700">
                  {t(QUESTION_TYPE_LABELS[row.type as QuestionType]) ?? row.type}
                  {row.required ? ` ${t('· required')}` : ''}
                </span>
              </li>
            ))}
          </ol>
          <form action={formAction} className="space-y-4" noValidate>
            <input type="hidden" name="questions" value={JSON.stringify(rows)} />
            <FormMessages state={state} />
            <div className="flex flex-wrap justify-between gap-3">
              <button type="button" onClick={() => setStep(0)} className={`${secondaryButtonClass} min-h-11`}>
                {t('Back to questions')}
              </button>
              <SubmitButton label={t('Publish this version')} pendingLabel={t('Publishing...')} />
            </div>
          </form>
        </section>
      ) : null}
    </div>
  );
}

// The question as the client's form draws it, from a builder row.
function previewOf(row: BuilderRow, index: number): SubmitQuestion {
  const number = (text: string) => (text.trim() === '' || Number.isNaN(Number(text)) ? null : Number(text));
  return {
    id: `preview-${index}`,
    type: row.type as QuestionType,
    label: row.label.trim(),
    required: row.required,
    options: parseOptions(row.options),
    unit: row.unit.trim() === '' ? null : row.unit.trim(),
    min: number(row.min),
    max: number(row.max),
    config: {
      firstLabel: row.labelA || 'First',
      secondLabel: row.labelB || 'Second',
      notePrompt: row.prompt || 'Add a note',
      multiline: row.multiline,
      stars: number(row.stars ?? '') ?? 5,
      count: number(row.photoCount ?? '') ?? 0,
      captions: row.captions ?? 'off',
    },
  };
}
