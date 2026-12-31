'use client';

import { useEffect, useId, useRef, useState, useTransition, type ReactNode } from 'react';
import { removeFormMedia, startFormMediaUpload } from '@/app/_actions/form-media';
import { saveCheckIn } from '@/app/app/_actions/check-in-tab';
import {
  hoursText,
  MEASUREMENT_KEYS,
  MEASUREMENT_LABELS,
  NOTES_MAX,
  parseCheckInValues,
  PHOTO_SLOTS,
  REST_DAY,
  SCALE_KEYS,
  SCALE_LABELS,
  SLEEP_HOURS_MAX,
  type CheckInValues,
  type Units,
} from '@/lib/check-in-wizard';
import { deviceStorage } from '@/lib/client-view/device-storage';
import { localMediaProblem } from '@/lib/media/check-in-photos';
import { BottomSheet } from '../bottom-sheet';
import { Icon } from '../icons';
import { PhotoThumb } from './photo-thumb';
import { ScaleSlider } from './scale-slider';
import { useT } from '#language';

export type WizardMode = { kind: 'new' } | { kind: 'edit'; date: string };

export type WizardProps = {
  formId: string;
  photosQuestionId: string;
  today: string;
  mode: WizardMode;
  initial: CheckInValues;
  units: Units;
  lastWeight: string | null;
  workouts: string[];
  symptomOptions: string[];
  mealPlanOptions: string[];
  draftKey: string;
};

type Step = 1 | 2 | 3;
const STEP_TITLES: Record<Step, string> = { 1: 'Your week', 2: 'Body', 3: 'Notes' };

// Which step shows each answer, so a refused save opens the step with the first problem.
const STEP_OF: Record<string, Step> = { photos: 2, waist: 2, hips: 2, chest: 2, arms: 2, legs: 2, notes: 3 };

// A draft is kept on this device between steps, for a week. Storage can be refused (private browsing): the check-in
// still works, without a draft.
const DRAFT_DAYS = 7;
type Draft = { date: string; step: Step; values: unknown; savedAt: number };

function readDraft(key: string, today: string): { date: string; step: Step; values: CheckInValues } | null {
  try {
    const raw = deviceStorage().getItem(key);
    const draft = raw ? (JSON.parse(raw) as Draft) : null;
    if (!draft || typeof draft.date !== 'string' || draft.date > today || Date.now() - draft.savedAt > DRAFT_DAYS * 86_400_000) return null;
    return { date: draft.date, step: draft.step === 2 || draft.step === 3 ? draft.step : 1, values: parseCheckInValues(draft.values) };
  } catch {
    return null;
  }
}

function writeDraft(key: string, draft: { date: string; step: Step; values: CheckInValues }) {
  try {
    deviceStorage().setItem(key, JSON.stringify({ ...draft, savedAt: Date.now() } satisfies Draft));
  } catch {
    // No draft this time.
  }
}

function clearDraft(key: string) {
  try {
    deviceStorage().removeItem(key);
  } catch {
    // Nothing to clear.
  }
}

const focus = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand)]';
const primaryButton = `bg-primary flex min-h-12 flex-1 items-center justify-center gap-2 rounded-full px-5 font-bold text-white disabled:opacity-60 ${focus}`;
const secondaryButton = `flex min-h-12 items-center justify-center rounded-full border border-[var(--card-line)] px-5 font-semibold text-[var(--ink-2)] ${focus}`;
const fieldClass = 'min-h-12 w-full rounded-2xl border px-4 text-base';

// "This Week's Check-In": three steps with a progress bar. Each step is checked again on save; the database has the
// last word on the week, the photos and the review.
export function CheckInWizard({ onSaved, ...props }: WizardProps & { onSaved: (streakWeeks: number) => void }) {
  const t = useT();
  const { formId, photosQuestionId, today, mode, units, lastWeight, workouts, symptomOptions, mealPlanOptions, draftKey } = props;
  // A new check-in picks up the draft left on this device. The wizard renders only in the browser (see CheckInSection),
  // so the draft can be read on the first render.
  const [draft] = useState(() => (mode.kind === 'new' ? readDraft(draftKey, today) : null));
  const [step, setStep] = useState<Step>(draft?.step ?? 1);
  const [date, setDate] = useState(draft?.date ?? (mode.kind === 'edit' ? mode.date : today));
  const [values, setValues] = useState<CheckInValues>(draft?.values ?? props.initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [restored, setRestored] = useState(draft !== null);
  const [symptomsOpen, setSymptomsOpen] = useState(false);
  const [uploading, setUploading] = useState<string | null>(null);
  const [photoMessage, setPhotoMessage] = useState<string | null>(null);
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const fresh = useRef(new Set<string>());
  const heading = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);
  const [saving, startSaving] = useTransition();

  // The draft is written on every change, so leaving halfway loses nothing.
  useEffect(() => {
    if (mode.kind === 'new') writeDraft(draftKey, { date, step, values });
  }, [date, draftKey, mode.kind, step, values]);

  // A new step moves focus to its title, so a screen reader starts reading there.
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    heading.current?.focus();
  }, [step]);

  const update = (change: (current: CheckInValues) => CheckInValues) => setValues((current) => change(current));

  function startOver() {
    for (const path of fresh.current) void removeFormMedia({ path });
    fresh.current.clear();
    clearDraft(draftKey);
    setValues(props.initial);
    setDate(today);
    setStep(1);
    setErrors({});
    setError(null);
    setRestored(false);
  }

  async function addPhoto(slot: string, file: File) {
    const problem = localMediaProblem('photo', { size: file.size, type: file.type });
    if (problem) {
      setPhotoMessage(problem);
      return;
    }
    setUploading(slot);
    setPhotoMessage(null);
    const start = await startFormMediaUpload({ questionId: photosQuestionId, mime: file.type, size: file.size });
    if (!start.ok) {
      setUploading(null);
      setPhotoMessage(start.message);
      return;
    }
    const put = await fetch(start.url, { method: 'PUT', headers: { 'content-type': file.type, 'x-upsert': 'false' }, body: file }).catch(() => null);
    setUploading(null);
    if (!put || !put.ok) {
      setPhotoMessage('The upload failed. Try again.');
      return;
    }
    const replaced = values.photos.find((photo) => photo.slot === slot);
    if (replaced && fresh.current.has(replaced.path)) {
      fresh.current.delete(replaced.path);
      void removeFormMedia({ path: replaced.path });
    }
    fresh.current.add(start.path);
    setPreviews((current) => ({ ...current, [start.path]: URL.createObjectURL(file) }));
    update((current) => ({ ...current, photos: [...current.photos.filter((photo) => photo.slot !== slot), { slot, path: start.path }] }));
  }

  function removePhoto(slot: string) {
    const photo = values.photos.find((item) => item.slot === slot);
    if (!photo) return;
    update((current) => ({ ...current, photos: current.photos.filter((item) => item.slot !== slot) }));
    // A photo from this visit is deleted now. A saved one stays until the changed check-in is saved without it.
    if (fresh.current.has(photo.path)) {
      fresh.current.delete(photo.path);
      void removeFormMedia({ path: photo.path });
    }
  }

  function save() {
    setError(null);
    setErrors({});
    startSaving(async () => {
      const result = await saveCheckIn({ formId, forDate: date, today, values });
      if (!result.ok) {
        setError(result.error);
        const fieldErrors = result.fieldErrors ?? {};
        setErrors(fieldErrors);
        const steps = Object.keys(fieldErrors).map((key) => STEP_OF[key] ?? 1);
        if (steps.length > 0) setStep(Math.min(...steps) as Step);
        return;
      }
      fresh.current.clear();
      clearDraft(draftKey);
      onSaved(result.streakWeeks);
    });
  }

  const workoutChoices = [...new Set([...workouts, ...(values.workout !== '' && values.workout !== REST_DAY ? [values.workout] : [])])];
  const symptomsText = values.symptoms.length === 0 ? t('None this week') : values.symptoms.join(', ');
  const measured = MEASUREMENT_KEYS.some((key) => values.measurements[key] !== '');

  return (
    <section className="client-card space-y-5 p-5" aria-labelledby="wizard-title">
      <div className="space-y-3">
        <div className="flex gap-1.5" aria-hidden="true">
          {([1, 2, 3] as const).map((n) => (
            <span key={n} className={`h-1.5 flex-1 rounded-full transition-colors ${n <= step ? 'bg-[var(--brand)]' : 'bg-[var(--track)]'}`} />
          ))}
        </div>
        <p className="client-label">{t('Step {0} of 3', step)}</p>
        <h2 id="wizard-title" ref={heading} tabIndex={-1} className="text-xl font-bold text-[var(--ink)] outline-none">
          {mode.kind === 'edit' ? t('Edit check-in') : t("This week's check-in")} · {t(STEP_TITLES[step])}
        </h2>
        {restored ? (
          <p className="flex flex-wrap items-center gap-x-3 text-sm text-[var(--ink-3)]">
            {t('Your draft was kept on this device.')}
            <button type="button" onClick={startOver} className={`min-h-11 font-semibold text-[var(--brand-text)] underline ${focus}`}>
              {t('Start over')}
            </button>
          </p>
        ) : null}
      </div>

      {error ? (
        <p role="alert" className="rounded-2xl border border-[color-mix(in_srgb,var(--bad-text)_40%,transparent)] p-3 text-sm font-semibold text-[var(--bad-text)]">
          {t(error)}
        </p>
      ) : null}

      {step === 1 ? (
        <div className="space-y-5">
          {mode.kind === 'new' ? (
            <TextField label={t('Date')} error={errors.date}>
              {(id, described) => (
                <input id={id} type="date" max={today} value={date} onChange={(event) => setDate(event.currentTarget.value)} aria-describedby={described} className={fieldClass} />
              )}
            </TextField>
          ) : null}
          <TextField label={t('Weight ({0})', units.weight)} hint={t('Optional.')} error={errors.weight}>
            {(id, described) => (
              <input
                id={id}
                type="text"
                inputMode="decimal"
                autoComplete="off"
                placeholder={lastWeight ?? ''}
                value={values.weight}
                onChange={(event) => {
                  const weight = event.currentTarget.value;
                  update((current) => ({ ...current, weight }));
                }}
                aria-describedby={described}
                aria-invalid={errors.weight ? true : undefined}
                className={fieldClass}
              />
            )}
          </TextField>

          {SCALE_KEYS.map((key) => (
            <ScaleSlider
              key={key}
              label={t(SCALE_LABELS[key])}
              value={values.scales[key]}
              min={1}
              max={10}
              format={(value) => `${value ?? '–'}/10`}
              onChange={(value) => update((current) => ({ ...current, scales: { ...current.scales, [key]: value } }))}
              error={errors[key]}
            />
          ))}
          <ScaleSlider
            label={t('Sleep hours')}
            value={values.sleepHours}
            min={0}
            max={SLEEP_HOURS_MAX}
            step={0.5}
            format={(value) => (value === null ? '–' : hoursText(value))}
            onChange={(sleepHours) => update((current) => ({ ...current, sleepHours }))}
            error={errors.sleep_hours}
          />

          <div>
            <p className="text-[15px] font-semibold text-[var(--ink)]" id="symptoms-label">
              {t('Symptom checklist')}
            </p>
            <button
              type="button"
              data-view-ok
              onClick={() => setSymptomsOpen(true)}
              aria-describedby="symptoms-label"
              className={`mt-1 flex min-h-12 w-full items-center justify-between gap-3 rounded-2xl border border-[var(--card-line)] bg-[var(--field)] px-4 text-left ${focus}`}
            >
              <span className="min-w-0 truncate text-[var(--ink)]">{t(symptomsText)}</span>
              <Icon name="chevronDown" size={18} className="shrink-0 text-[var(--ink-3)]" />
            </button>
            {errors.symptoms ? (
              <p role="alert" className="text-sm text-[var(--bad-text)]">
                {t(errors.symptoms)}
              </p>
            ) : null}
          </div>

          <TextField label={t('Workout completed')} error={errors.workout}>
            {(id, described) => (
              <select
                id={id}
                value={values.workout}
                onChange={(event) => {
                  const workout = event.currentTarget.value;
                  update((current) => ({ ...current, workout }));
                }}
                aria-describedby={described}
                className={fieldClass}
              >
                <option value="">{t('Choose a workout')}</option>
                {workoutChoices.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
                <option value={REST_DAY}>{t(REST_DAY)}</option>
              </select>
            )}
          </TextField>

          <TextField label={t('Meal plan followed')} error={errors.meal_plan}>
            {(id, described) => (
              <select
                id={id}
                value={values.mealPlan}
                onChange={(event) => {
                  const mealPlan = event.currentTarget.value;
                  update((current) => ({ ...current, mealPlan }));
                }}
                aria-describedby={described}
                className={fieldClass}
              >
                <option value="">{t('Choose an answer')}</option>
                {mealPlanOptions.map((option) => (
                  <option key={option} value={option}>
                    {t(option)}
                  </option>
                ))}
              </select>
            )}
          </TextField>

          <button type="button" data-view-ok onClick={() => setStep(2)} className={`${primaryButton} w-full`}>
            {t('Continue')} <Icon name="arrowRight" size={18} />
          </button>
        </div>
      ) : null}

      {step === 2 ? (
        <div className="space-y-5">
          <fieldset className="space-y-3">
            <legend className="text-[15px] font-semibold text-[var(--ink)]">
              {t('Progress photos')} <span className="font-normal text-[var(--ink-3)]">{t('(optional)')}</span>
            </legend>
            <ul className="grid grid-cols-2 gap-3">
              {PHOTO_SLOTS.map((slot) => {
                const photo = values.photos.find((item) => item.slot === slot);
                return (
                  <li key={slot}>
                    {photo ? (
                      <div className="relative aspect-[3/4] overflow-hidden rounded-2xl border border-[var(--card-line)]">
                        <PhotoThumb path={photo.path} preview={previews[photo.path]} alt={t('{0} photo', slot)} />
                        <span className="absolute bottom-2 left-2 rounded-full bg-black/55 px-2 py-0.5 text-xs font-semibold text-white">{t(slot)}</span>
                        <button
                          type="button"
                          onClick={() => removePhoto(slot)}
                          aria-label={t('Remove the {0} photo', t(slot).toLowerCase())}
                          className={`absolute right-1 top-1 flex h-11 w-11 items-center justify-center ${focus}`}
                        >
                          <span aria-hidden="true" className="flex h-8 w-8 items-center justify-center rounded-full bg-black/60 text-white">
                            <Icon name="close" size={16} />
                          </span>
                        </button>
                      </div>
                    ) : (
                      <PhotoPicker slot={slot} busy={uploading === slot} disabled={uploading !== null} onPick={(file) => void addPhoto(slot, file)} />
                    )}
                  </li>
                );
              })}
            </ul>
            <p role="status" className="text-sm text-[var(--ink-3)]">
              {uploading ? t('Uploading the {0} photo…', t(uploading).toLowerCase()) : (t.maybe(photoMessage) ?? t('Only you and your coach can see these.'))}
            </p>
            {errors.photos ? (
              <p role="alert" className="text-sm text-[var(--bad-text)]">
                {t(errors.photos)}
              </p>
            ) : null}
          </fieldset>

          <details open={measured || MEASUREMENT_KEYS.some((key) => errors[key])} className="group rounded-2xl border border-[var(--card-line)]">
            <summary className={`flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 font-semibold text-[var(--ink)] ${focus}`}>
              <span>
                {t('Body measurements')} <span className="font-normal text-[var(--ink-3)]">{t('(optional)')}</span>
              </span>
              <Icon name="chevronDown" size={18} className="text-[var(--ink-3)] transition-transform group-open:rotate-180" />
            </summary>
            <div className="grid grid-cols-2 gap-3 px-4 pb-4">
              {MEASUREMENT_KEYS.map((key) => (
                <TextField key={key} label={`${t(MEASUREMENT_LABELS[key])} (${t(units.body)})`} error={errors[key]}>
                  {(id, described) => (
                    <input
                      id={id}
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      value={values.measurements[key]}
                      onChange={(event) => {
                        const text = event.currentTarget.value;
                        update((current) => ({ ...current, measurements: { ...current.measurements, [key]: text } }));
                      }}
                      aria-describedby={described}
                      aria-invalid={errors[key] ? true : undefined}
                      className={fieldClass}
                    />
                  )}
                </TextField>
              ))}
            </div>
          </details>

          <div className="flex gap-3">
            <button type="button" data-view-ok onClick={() => setStep(1)} className={secondaryButton}>
              {t('Back|button')}
            </button>
            <button type="button" data-view-ok onClick={() => setStep(3)} disabled={uploading !== null} className={primaryButton}>
              {t('Continue')} <Icon name="arrowRight" size={18} />
            </button>
          </div>
        </div>
      ) : null}

      {step === 3 ? (
        <div className="space-y-5">
          <TextField label={t('Notes for your coach')} hint={t('How did the week go? Anything your coach should know?')} error={errors.notes}>
            {(id, described) => (
              <textarea
                id={id}
                rows={6}
                maxLength={NOTES_MAX}
                value={values.notes}
                onChange={(event) => {
                  const notes = event.currentTarget.value;
                  update((current) => ({ ...current, notes }));
                }}
                aria-describedby={described}
                className="w-full rounded-2xl border px-4 py-3 text-base"
              />
            )}
          </TextField>
          <div className="flex gap-3">
            <button type="button" data-view-ok onClick={() => setStep(2)} className={secondaryButton}>
              {t('Back|button')}
            </button>
            <button type="button" onClick={save} disabled={saving} className={primaryButton}>
              {saving ? t('Saving…') : mode.kind === 'edit' ? t('Save changes') : t('Save Check-In')}
            </button>
          </div>
        </div>
      ) : null}

      <BottomSheet open={symptomsOpen} onClose={() => setSymptomsOpen(false)} eyebrow={t('This week')} title={t('Symptom checklist')}>
        <fieldset className="space-y-1">
          <legend className="sr-only">{t('Symptoms this week')}</legend>
          <label className="flex min-h-12 items-center gap-3 rounded-2xl px-2 text-[var(--ink)]">
            <input
              type="checkbox"
              checked={values.symptoms.length === 0}
              onChange={() => update((current) => ({ ...current, symptoms: [] }))}
              className="h-5 w-5 accent-[var(--brand)]"
            />
            {t('None this week')}
          </label>
          {symptomOptions.map((symptom) => (
            <label key={symptom} className="flex min-h-12 items-center gap-3 rounded-2xl px-2 text-[var(--ink)]">
              <input
                type="checkbox"
                checked={values.symptoms.includes(symptom)}
                onChange={(event) => {
                  const on = event.currentTarget.checked;
                  update((current) => ({
                    ...current,
                    symptoms: on ? [...current.symptoms, symptom] : current.symptoms.filter((item) => item !== symptom),
                  }));
                }}
                className="h-5 w-5 accent-[var(--brand)]"
              />
              {t(symptom)}
            </label>
          ))}
        </fieldset>
        <button type="button" data-view-ok onClick={() => setSymptomsOpen(false)} className={`${primaryButton} mt-4 w-full`}>
          {t('Done')}
        </button>
      </BottomSheet>
    </section>
  );
}

// A label, an optional hint and an error around one input. The input gets the ids through the render function.
function TextField({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: (id: string, describedBy: string | undefined) => ReactNode }) {
  const t = useT();
  const id = useId();
  const described = [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(' ') || undefined;
  return (
    <div>
      <label htmlFor={id} className="text-[15px] font-semibold text-[var(--ink)]">
        {label}
      </label>
      {hint ? (
        <p id={`${id}-hint`} className="text-sm text-[var(--ink-3)]">
          {t(hint)}
        </p>
      ) : null}
      <div className="mt-1">{children(id, described)}</div>
      {error ? (
        <p id={`${id}-error`} role="alert" className="mt-1 text-sm text-[var(--bad-text)]">
          {t(error)}
        </p>
      ) : null}
    </div>
  );
}

// A dashed tile that opens the camera or the photo library.
function PhotoPicker({ slot, busy, disabled, onPick }: { slot: string; busy: boolean; disabled: boolean; onPick: (file: File) => void }) {
  const t = useT();
  const id = useId();
  return (
    <label
      htmlFor={id}
      className={`flex aspect-[3/4] cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[var(--card-line)] text-[var(--ink-3)] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--brand)] ${
        disabled ? 'cursor-not-allowed opacity-60' : 'hover:border-[var(--brand)] hover:text-[var(--brand-text)]'
      }`}
    >
      <Icon name="camera" size={26} />
      <span className="font-semibold">{busy ? t('Uploading…') : t(slot)}</span>
      <input
        id={id}
        type="file"
        accept="image/*"
        disabled={disabled}
        className="sr-only"
        aria-label={t('Add a {0} photo', t(slot).toLowerCase())}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (file) onPick(file);
        }}
      />
    </label>
  );
}
