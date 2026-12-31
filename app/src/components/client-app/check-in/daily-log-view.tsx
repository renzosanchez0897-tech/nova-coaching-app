'use client';

import Link from 'next/link';
import { useId, useMemo, useOptimistic, useState, useTransition, type ReactNode } from 'react';
import { saveDailyEntry } from '@/app/app/_actions/check-in-tab';
import { setMealEaten } from '@/app/app/_actions/diet';
import { logHabit } from '@/app/_actions/habits';
import { logSupplement } from '@/app/_actions/supplements';
import { REST_DAY } from '@/lib/check-in-wizard';
import type { DailyValues, Tracker } from '@/lib/daily-log-trackers';
import type { WeightUnit } from '@/lib/constants';
import { mealTicks, nextMealDone, type PlanMeal } from '@/lib/meal-plan-day';
import { CheckCircle } from '../meal-plan-view';
import { ScaleSlider } from './scale-slider';
import { useT } from '#language';
import { eachPart } from '@/lib/language/translate';

export type DayChip = { date: string; label: string };
export type HistoryItem = { date: string; label: string; summary: string; notes: string };
export type TickRow = { id: string; name: string; detail: string | null; done: boolean };

const focus = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand)]';
const fieldClass = 'min-h-12 w-full rounded-2xl border px-4 text-base';

// One day of the Daily Log: the trackers the coach turned on, the day's meals, supplements and habits as ticks that save
// at once, notes, and the last seven entries. Answers save with Save Entry; ticks are their own records.
export function DailyLogView(props: {
  formId: string;
  // The day shown, and the client's own today (the page's date).
  date: string;
  today: string;
  chips: DayChip[];
  unit: WeightUnit;
  trackers: Tracker[];
  initial: DailyValues;
  sent: boolean;
  editable: boolean;
  history: HistoryItem[];
  workouts: string[];
  mealPlanOptions: string[];
  meals: { meals: PlanMeal[]; ticked: string[]; editable: boolean } | null;
  supplements: TickRow[];
  habits: TickRow[];
}) {
  const t = useT();
  const { formId, date, today, chips, unit, trackers, editable, history, workouts, mealPlanOptions } = props;
  const on = new Set(trackers);
  const [values, setValues] = useState(props.initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, startSaving] = useTransition();
  const set = <K extends keyof DailyValues>(key: K, value: DailyValues[K]) => setValues((current) => ({ ...current, [key]: value }));

  function save() {
    setMessage(null);
    setErrors({});
    startSaving(async () => {
      const result = await saveDailyEntry({ formId, forDate: date, values });
      if (!result.ok) {
        setErrors(result.fieldErrors ?? {});
        setMessage({ ok: false, text: t(result.error) });
        return;
      }
      setMessage({ ok: true, text: t('Saved.') });
    });
  }

  const wellbeing = on.has('sleep') || on.has('hrv') || on.has('energy') || on.has('mood');
  const training = on.has('workout') || on.has('meal_plan') || (on.has('meals') && props.meals) || (on.has('supplements') && props.supplements.length > 0);
  const workoutChoices = [...new Set([...workouts, ...(values.workout !== '' && values.workout !== REST_DAY ? [values.workout] : [])])];

  return (
    <>
      <nav aria-label={t('Pick a day')} className="flex gap-2">
        {chips.map((chip) => {
          const current = chip.date === date;
          return (
            <Link
              key={chip.date}
              href={`/app/daily-log?date=${today}&day=${chip.date}`}
              aria-current={current ? 'date' : undefined}
              className={`flex min-h-11 flex-1 items-center justify-center rounded-full border px-3 text-sm font-semibold ${focus} ${
                current ? 'border-transparent bg-[var(--brand-strong)] text-[#ffffff]' : 'border-[var(--card-line)] bg-[var(--card)] text-[var(--ink-2)]'
              }`}
            >
              {t(chip.label)}
            </Link>
          );
        })}
      </nav>

      <section className="client-card space-y-6 p-5" aria-labelledby="daily-title">
        <div>
          <h2 id="daily-title" className="text-xl font-bold text-[var(--ink)]">
            {props.sent ? t('Your log for this day') : t("Log today's metrics")}
          </h2>
          {!editable ? <p className="text-sm text-[var(--ink-3)]">{t('Days older than two days can no longer be changed.')}</p> : null}
        </div>

        {on.has('weight') ? (
          <Group title={t('Biometrics')}>
            <Field label={t('Weight ({0})', unit)} error={errors.weight}>
              {(id, described) => (
                <input id={id} type="text" inputMode="decimal" autoComplete="off" value={values.weight} onChange={(event) => set('weight', event.currentTarget.value)} aria-describedby={described} disabled={!editable} className={fieldClass} />
              )}
            </Field>
          </Group>
        ) : null}

        {wellbeing ? (
          <Group title={t('Wellbeing')}>
            {on.has('sleep') || on.has('hrv') ? (
              <div className="grid grid-cols-2 gap-3">
                {on.has('sleep') ? (
                  <Field label={t('Sleep (hrs)')} error={errors.sleep}>
                    {(id, described) => (
                      <input id={id} type="text" inputMode="decimal" autoComplete="off" value={values.sleep} onChange={(event) => set('sleep', event.currentTarget.value)} aria-describedby={described} disabled={!editable} className={fieldClass} />
                    )}
                  </Field>
                ) : null}
                {on.has('hrv') ? (
                  <Field label={t('HRV (ms)')} error={errors.hrv}>
                    {(id, described) => (
                      <input id={id} type="text" inputMode="numeric" autoComplete="off" value={values.hrv} onChange={(event) => set('hrv', event.currentTarget.value)} aria-describedby={described} disabled={!editable} className={fieldClass} />
                    )}
                  </Field>
                ) : null}
              </div>
            ) : null}
            {on.has('energy') ? (
              <ScaleSlider label={t('Energy')} value={values.energy} min={1} max={10} format={(value) => `${value ?? '–'}/10`} onChange={(value) => set('energy', value)} error={errors.energy} />
            ) : null}
            {on.has('mood') ? (
              <ScaleSlider label={t('Mood')} value={values.mood} min={1} max={10} format={(value) => `${value ?? '–'}/10`} onChange={(value) => set('mood', value)} error={errors.mood} />
            ) : null}
          </Group>
        ) : null}

        {training ? (
          <Group title={t('Training & nutrition')}>
            {on.has('workout') ? (
              <Field label={t('Workout completed')} error={errors.workout}>
                {(id, described) => (
                  <select id={id} value={values.workout} onChange={(event) => set('workout', event.currentTarget.value)} aria-describedby={described} disabled={!editable} className={fieldClass}>
                    <option value="">{t('Choose a workout')}</option>
                    {workoutChoices.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                    <option value={REST_DAY}>{t(REST_DAY)}</option>
                  </select>
                )}
              </Field>
            ) : null}
            {on.has('meal_plan') ? (
              <Field label={t('Meal plan followed')} error={errors.meal_plan}>
                {(id, described) => (
                  <select id={id} value={values.mealPlan} onChange={(event) => set('mealPlan', event.currentTarget.value)} aria-describedby={described} disabled={!editable} className={fieldClass}>
                    <option value="">{t('Choose an answer')}</option>
                    {mealPlanOptions.map((option) => (
                      <option key={option} value={option}>
                        {t(option)}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
            ) : null}
            {on.has('meals') && props.meals ? <MealsToday date={date} {...props.meals} /> : null}
            {on.has('supplements') && props.supplements.length > 0 ? (
              <Ticks
                title={t('Supplements')}
                count={(done, total) => `${done} of ${total} taken`}
                rows={props.supplements}
                date={date}
                editable={editable}
                save={(id, value) => logSupplement({ assignmentId: id, logDate: date, value })}
              />
            ) : null}
          </Group>
        ) : null}

        {props.habits.length > 0 ? (
          <Ticks title={t('Habits')} count={(done, total) => `${done} of ${total} done`} rows={props.habits} date={date} editable={editable} save={(id, value) => logHabit({ assignmentId: id, logDate: date, value })} />
        ) : null}

        <Field label={t('Notes')} error={errors.notes}>
          {(id, described) => (
            <textarea id={id} rows={3} maxLength={2000} value={values.notes} onChange={(event) => set('notes', event.currentTarget.value)} aria-describedby={described} disabled={!editable} className="w-full rounded-2xl border px-4 py-3 text-base" />
          )}
        </Field>

        {message ? (
          <p role={message.ok ? 'status' : 'alert'} className={`text-sm font-semibold ${message.ok ? 'text-[var(--good)]' : 'text-[var(--bad-text)]'}`}>
            {t(message.text)}
          </p>
        ) : null}
        <button
          type="button"
          onClick={save}
          disabled={saving || !editable}
          className={`bg-primary flex min-h-12 w-full items-center justify-center rounded-full font-bold text-white disabled:opacity-60 ${focus}`}
        >
          {saving ? t('Saving…') : t('Save Entry')}
        </button>
      </section>

      <section className="space-y-3" aria-labelledby="recent-title">
        <h2 id="recent-title" className="client-label px-1">
          {t('Recent history')}
        </h2>
        {history.length === 0 ? (
          <div className="client-card p-5 text-center">
            <p className="font-semibold text-[var(--ink)]">{t('No entries yet')}</p>
            <p className="text-sm text-[var(--ink-3)]">{t('Your saved days show here.')}</p>
          </div>
        ) : (
          <ul className="client-card divide-y divide-[var(--card-line)]">
            {history.map((entry) => (
              <li key={entry.date} className="px-4 py-3">
                <Link href={`/app/daily-log?date=${today}&day=${entry.date}`} className={`block ${focus}`}>
                  <span className="font-semibold text-[var(--ink)]">{t(entry.label)}</span>
                  <span className="block text-sm text-[var(--ink-3)]">{eachPart(t, entry.summary)}</span>
                  {entry.notes ? <span className="mt-1 block truncate text-sm text-[var(--ink-2)]">{entry.notes}</span> : null}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="space-y-4">
      <legend className="client-label mb-3">{title}</legend>
      {children}
    </fieldset>
  );
}

function Field({ label, error, children }: { label: string; error?: string; children: (id: string, describedBy: string | undefined) => ReactNode }) {
  const t = useT();
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="text-[15px] font-semibold text-[var(--ink)]">
        {label}
      </label>
      <div className="mt-1">{children(id, error ? `${id}-error` : undefined)}</div>
      {error ? (
        <p id={`${id}-error`} role="alert" className="mt-1 text-sm text-[var(--bad-text)]">
          {t(error)}
        </p>
      ) : null}
    </div>
  );
}

// MEALS TODAY: one row per meal, ticked with the same records as the meal plan, so a tick shows in both places.
function MealsToday({ date, meals, ticked: saved, editable }: { date: string; meals: PlanMeal[]; ticked: string[]; editable: boolean }) {
  const t = useT();
  const base = useMemo(() => new Set(saved), [saved]);
  const [ticked, apply] = useOptimistic(base, (state: Set<string>, tick: { ids: string[]; done: boolean }) => {
    const next = new Set(state);
    for (const id of tick.ids) {
      if (tick.done) next.add(id);
      else next.delete(id);
    }
    return next;
  });
  const [, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const eaten = meals.filter((meal) => mealTicks(meal, ticked).state === 'all').length;

  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-[15px] font-semibold text-[var(--ink)]">{t('Meals today')}</p>
        <p className="text-sm text-[var(--ink-3)]">
          {t('{0} of {1} eaten · Saves as you tick', eaten, meals.length)}
        </p>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-[var(--bad-text)]">
          {t(error)}
        </p>
      ) : null}
      <ul className="divide-y divide-[var(--card-line)] rounded-2xl border border-[var(--card-line)]">
        {meals.map((meal) => {
          const state = mealTicks(meal, ticked).state;
          return (
            <li key={meal.id} className="flex items-center gap-2 py-1 pl-1 pr-3">
              <CheckCircle
                state={state}
                size={26}
                disabled={!editable || meal.foods.length === 0}
                label={state === 'all' ? t('Untick {0}', t(meal.name)) : t('Mark {0} as eaten', t(meal.name))}
                onClick={() => {
                  const done = nextMealDone(state);
                  setError(null);
                  start(async () => {
                    apply({ ids: meal.foods.map((food) => food.id), done });
                    const result = await setMealEaten(meal.id, date, done);
                    if (!result.ok) setError(result.error);
                  });
                }}
              />
              <div className="min-w-0">
                <p className="font-semibold text-[var(--ink)]">{t(meal.name)}</p>
                <p className="truncate text-sm text-[var(--ink-3)]">{meal.foods.map((food) => food.name).join(', ') || t('No foods yet')}</p>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// Supplements or habits for the day: each tick saves at once.
function Ticks({
  title,
  count,
  rows,
  editable,
  save,
}: {
  title: string;
  count: (done: number, total: number) => string;
  rows: TickRow[];
  date: string;
  editable: boolean;
  save: (id: string, value: boolean) => Promise<{ ok: true } | { ok: false; error: string }>;
}) {
  const t = useT();
  const base = useMemo(() => new Set(rows.filter((row) => row.done).map((row) => row.id)), [rows]);
  const [done, apply] = useOptimistic(base, (state: Set<string>, tick: { id: string; value: boolean }) => {
    const next = new Set(state);
    if (tick.value) next.add(tick.id);
    else next.delete(tick.id);
    return next;
  });
  const [, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-[15px] font-semibold text-[var(--ink)]">{title}</p>
        <p className="text-sm text-[var(--ink-3)]">{count(done.size, rows.length)}</p>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-[var(--bad-text)]">
          {t(error)}
        </p>
      ) : null}
      <ul className="divide-y divide-[var(--card-line)] rounded-2xl border border-[var(--card-line)]">
        {rows.map((row) => {
          const isDone = done.has(row.id);
          return (
            <li key={row.id} className="flex items-center gap-2 py-1 pl-1 pr-3">
              <CheckCircle
                state={isDone ? 'all' : 'none'}
                size={26}
                disabled={!editable}
                label={isDone ? t('Untick {0}', row.name) : t('Tick {0}', row.name)}
                onClick={() => {
                  setError(null);
                  start(async () => {
                    apply({ id: row.id, value: !isDone });
                    const result = await save(row.id, !isDone);
                    if (!result.ok) setError(result.error);
                  });
                }}
              />
              <div className="min-w-0">
                <p className="font-semibold text-[var(--ink)]">{row.name}</p>
                {row.detail ? <p className="truncate text-sm text-[var(--ink-3)]">{t(row.detail)}</p> : null}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
