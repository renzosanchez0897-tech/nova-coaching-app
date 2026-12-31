'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useAppRouter } from '@/components/client-view/client-view-context';
import { logSet } from '@/app/_actions/logging';
import { ExerciseVideo } from '@/components/today/exercise-video';
import type { TodayExercise, TodayWorkout } from '@/lib/client-today';
import type { WeightUnit } from '@/lib/constants';
import { isSecureLink } from '@/lib/exercise-video';
import { validateSetLog } from '@/lib/set-log';
import {
  addRest,
  elapsedSeconds,
  formatClock,
  lastWeightFor,
  newRecords,
  restLeft,
  sessionVolume,
  tickValues,
  toggleClock,
  toggleRest,
} from '@/lib/workout-session';
import { FinishSheet, type WorkoutSummary } from './finish-sheet';
import { Icon } from './icons';
import { RestBar } from './rest-bar';
import {
  activeSnapshot,
  clearDraft,
  makeBeeper,
  readDraft,
  setKey,
  subscribeActive,
  writeActive,
  writeDraft,
  type ActiveWorkout,
  type Draft,
  type DraftSet,
} from './workout-store';
import { useT } from '#language';

// Last session's weight per set number, and the heaviest earlier set, for each exercise of the workout.
export type ExerciseHint = { last: [number, number][]; best: number | null };

const noSubscribe = () => () => {};
const RETRY_MS = 20_000;

function numbers(count: number): number[] {
  return Array.from({ length: count }, (_, index) => index + 1);
}

function serverDraft(workout: TodayWorkout): Draft {
  const draft: Draft = {};
  for (const exercise of workout.assignment_exercises) {
    for (const setNumber of numbers(exercise.sets)) {
      const log = exercise.set_logs.find((item) => item.set_number === setNumber);
      draft[setKey(exercise.id, setNumber)] = {
        reps: log?.reps_done === null || log?.reps_done === undefined ? '' : String(log.reps_done),
        weight: log?.weight === null || log?.weight === undefined ? '' : String(log.weight),
        rpe: log?.rpe === null || log?.rpe === undefined ? '' : String(log.rpe),
        done: log?.done ?? false,
        synced: true,
      };
    }
  }
  return draft;
}

// The server's sets, with any set this device has not sent yet laid over them.
function initialDraft(workout: TodayWorkout): Draft {
  const draft = serverDraft(workout);
  if (typeof window === 'undefined') return draft;
  const local = readDraft(workout.id);
  for (const [key, value] of Object.entries(local)) {
    if (key in draft && !value.synced) draft[key] = value;
  }
  return draft;
}

function eyebrowOf(workout: TodayWorkout, locale: string): string {
  const day = new Date(`${workout.assigned_on}T00:00:00Z`).toLocaleDateString(locale, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
  return `${day} · ${workout.workout_name}`;
}

function targetOf(exercise: TodayExercise): string {
  return exercise.track === 'strength' ? `${exercise.reps} reps` : (exercise.distance_or_time ?? exercise.reps);
}

function restOf(exercise: TodayExercise): string {
  if (exercise.rest_text) return exercise.rest_text;
  return exercise.rest_seconds >= 60 ? formatClock(exercise.rest_seconds) : `${exercise.rest_seconds}s`;
}

// The full-screen workout logger. Every change is kept on the device first; each set is then saved to the server as
// it is ticked (or when a box loses focus). Ticking a set starts the rest timer. Guided mode shows one exercise at a time.
export function WorkoutLogger({
  workout,
  unit,
  date,
  guided,
  hints,
}: {
  workout: TodayWorkout;
  unit: WeightUnit;
  date: string;
  guided: boolean;
  hints: Record<string, ExerciseHint>;
}) {
  const t = useT();
  const router = useAppRouter();
  const hydrated = useSyncExternalStore(noSubscribe, () => true, () => false);
  const stored = useSyncExternalStore(subscribeActive, activeSnapshot, () => null);
  const active = stored && stored.id === workout.id ? stored : null;
  const [sets, setSets] = useState<Draft>(() => initialDraft(workout));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [asking, setAsking] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  // Guided mode opens on the first exercise that still has a set to do.
  const [step, setStep] = useState(() =>
    Math.max(
      0,
      workout.assignment_exercises.findIndex((exercise) => numbers(exercise.sets).some((setNumber) => !exercise.set_logs.some((log) => log.set_number === setNumber && log.done))),
    ),
  );
  const [summary, setSummary] = useState<WorkoutSummary | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const beeper = useMemo(() => makeBeeper(), []);
  const setsRef = useRef(sets);
  const exercises = workout.assignment_exercises;
  const lastWeights = useMemo(
    () => new Map(Object.entries(hints).map(([id, hint]) => [id, { lastWeights: new Map(hint.last) }])),
    [hints],
  );

  // Starts this workout's clock when the logger opens, unless it is already running.
  useEffect(() => {
    const current = activeSnapshot();
    if (current && current.id === workout.id) {
      if (current.guided !== guided) writeActive({ ...current, guided });
      return;
    }
    writeActive({
      id: workout.id,
      date,
      name: workout.workout_name,
      guided,
      clock: { startedAt: Date.now(), pausedAt: null, pausedMs: 0 },
      rest: null,
      muted: current?.muted ?? false,
      touched: false,
    });
  }, [workout.id, workout.workout_name, date, guided]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Keeps the sets on the device after every change.
  useEffect(() => {
    setsRef.current = sets;
    if (hydrated) writeDraft(workout.id, sets);
  }, [sets, hydrated, workout.id]);

  const updateActive = useCallback(
    (change: (current: ActiveWorkout) => ActiveWorkout) => {
      const current = activeSnapshot();
      if (current && current.id === workout.id) writeActive(change(current));
    },
    [workout.id],
  );

  // Sends one set to the server. A refusal shows on the set; a lost connection leaves it unsynced for the next try.
  const push = useCallback(async (key: string, value: DraftSet) => {
    const [exerciseId, setText] = key.split(':');
    try {
      const result = await logSet({ assignmentExerciseId: exerciseId, setNumber: Number(setText), reps: value.reps, weight: value.weight, done: value.done, rpe: value.rpe });
      if (!result.ok) {
        setErrors((current) => ({ ...current, [key]: result.error }));
        return;
      }
      setErrors((current) => {
        if (!(key in current)) return current;
        const next = { ...current };
        delete next[key];
        return next;
      });
      setSets((current) => (current[key] === value ? { ...current, [key]: { ...value, synced: true } } : current));
    } catch {
      // Offline or the server did not answer: the set stays on the device and is sent again.
    }
  }, []);

  // Sends unsynced sets again every 20 seconds and as soon as the connection is back.
  useEffect(() => {
    const retry = () => {
      for (const [key, value] of Object.entries(setsRef.current)) {
        if (!value.synced) void push(key, value);
      }
    };
    retry();
    const timer = window.setInterval(retry, RETRY_MS);
    window.addEventListener('online', retry);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', retry);
    };
  }, [push]);

  const rest = active?.rest ?? null;
  const left = rest ? restLeft(rest, now) : null;

  // At the end of a rest: a beep and a buzz (unless muted), then the bar slides away.
  useEffect(() => {
    if (left !== 0 || !rest) return;
    if (!active?.muted) {
      beeper.beep();
      navigator.vibrate?.([180, 80, 180]);
    }
    const timer = window.setTimeout(() => updateActive((current) => ({ ...current, rest: null })), 700);
    return () => window.clearTimeout(timer);
    // Runs once per rest end: when the time left reaches 0 for this rest.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left === 0, rest?.endsAt]);

  function change(key: string, patch: Partial<DraftSet>) {
    setSets((current) => ({ ...current, [key]: { ...current[key], ...patch, synced: false } }));
    if (asking === key && patch.reps) setAsking(null);
    if (active && !active.touched) updateActive((current) => ({ ...current, touched: true }));
  }

  function saveTyped(exercise: TodayExercise, setNumber: number) {
    const key = setKey(exercise.id, setNumber);
    const value = setsRef.current[key];
    if (!value || value.synced) return;
    const checked = validateSetLog({ setNumber, sets: exercise.sets, reps: value.reps, weight: value.weight, done: value.done });
    if (!checked.ok) {
      setErrors((current) => ({ ...current, [key]: checked.error }));
      return;
    }
    void push(key, value);
  }

  function tick(exercise: TodayExercise, setNumber: number) {
    beeper.unlock();
    const key = setKey(exercise.id, setNumber);
    const current = sets[key];
    if (current.done) {
      const next = { ...current, done: false, synced: false };
      setSets((all) => ({ ...all, [key]: next }));
      void push(key, next);
      return;
    }
    const filled = tickValues(current, { targetReps: exercise.reps, lastWeight: lastWeightFor(lastWeights.get(exercise.id), setNumber) });
    if (!filled.ok) {
      setAsking(key);
      document.getElementById(`${key}-reps`)?.focus();
      return;
    }
    const checked = validateSetLog({ setNumber, sets: exercise.sets, reps: filled.reps, weight: filled.weight, done: true });
    if (!checked.ok) {
      setErrors((all) => ({ ...all, [key]: checked.error }));
      return;
    }
    const next: DraftSet = { ...current, reps: filled.reps, weight: filled.weight, done: true, synced: false };
    setSets((all) => ({ ...all, [key]: next }));
    setAsking(null);
    void push(key, next);
    updateActive((running) => ({
      ...running,
      touched: true,
      rest: exercise.rest_seconds > 0 ? { endsAt: Date.now() + exercise.rest_seconds * 1000, total: exercise.rest_seconds, pausedLeft: null } : running.rest,
    }));
  }

  function leave() {
    const current = activeSnapshot();
    // A workout with nothing logged in this session simply closes; otherwise it keeps running as the floating pill.
    if (current && current.id === workout.id && !current.touched) writeActive(null);
    router.push(`/app/workouts?date=${date}&w=${workout.id}`);
  }

  const all = exercises.flatMap((exercise) => numbers(exercise.sets).map((setNumber) => sets[setKey(exercise.id, setNumber)]));
  const done = all.filter((set) => set?.done).length;
  const pending = all.filter((set) => set && !set.synced).length;
  const elapsed = active ? elapsedSeconds(active.clock, now) : 0;
  const clockPaused = active?.clock.pausedAt !== null && active?.clock.pausedAt !== undefined;

  function finish() {
    const logged = exercises.map((exercise) => ({ name: exercise.exercise_name, sets: numbers(exercise.sets).map((setNumber) => sets[setKey(exercise.id, setNumber)]) }));
    const history = new Map(exercises.map((exercise) => [exercise.exercise_name.trim().toLowerCase(), { best: hints[exercise.id]?.best ?? null }]));
    setSummary({ seconds: elapsed, sets: done, total: all.length, volume: sessionVolume(logged.flatMap((exercise) => exercise.sets)), records: newRecords(logged, history) });
  }

  function close() {
    writeActive(null);
    if (Object.values(setsRef.current).every((set) => set.synced)) clearDraft(workout.id);
    router.push(`/app/workouts?date=${date}&w=${workout.id}`);
    router.refresh();
  }

  const shown = guided ? exercises.slice(step, step + 1) : exercises;

  return (
    <>
      <section className="client-hero relative mx-[calc(50%-50vw)] px-4 pb-6 pt-[max(1rem,env(safe-area-inset-top))]">
        <div className="mx-auto max-w-2xl">
          <div className="flex items-center justify-between">
            <button
              type="button"
              data-view-ok
              onClick={leave}
              aria-label={t('Leave the logger')}
              className="flex h-12 w-12 items-center justify-center rounded-full border border-white/25 bg-white/15 text-white hover:bg-white/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              <Icon name="close" size={22} />
            </button>
            {guided ? <span className="rounded-full bg-white/15 px-3 py-1 text-xs font-bold uppercase tracking-wider text-white/85">{t('Guided')}</span> : null}
          </div>
          <p className="mt-5 flex items-center gap-3 text-[12px] font-semibold uppercase tracking-[0.2em] text-white/80">
            <span aria-hidden="true" className="h-px w-6 bg-white/70" />
            <span className="truncate">{eyebrowOf(workout, t.locale)}</span>
          </p>
          <h1 className="mt-2 text-[30px] font-bold leading-tight text-white">{t('Log workout')}</h1>
          <div className="mt-4 flex items-center gap-3 text-white">
            <span className="flex items-center gap-2 text-2xl font-bold tabular-nums" aria-label={t('Workout time {0}', formatClock(elapsed))}>
              <span aria-hidden="true">⏱</span>
              {hydrated ? formatClock(elapsed) : '0:00'}
            </span>
            <button
              type="button"
              onClick={() => updateActive((current) => ({ ...current, clock: toggleClock(current.clock, Date.now()) }))}
              aria-label={clockPaused ? t('Resume the workout clock') : t('Pause the workout clock')}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-sm hover:bg-white/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              {clockPaused ? '▶' : '❚❚'}
            </button>
            <span className="ml-auto text-sm font-semibold text-white/85">
              {t('{0} of {1} sets', hydrated ? done : 0, all.length)}
            </span>
          </div>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/15" aria-hidden="true">
            <div className="h-full rounded-full bg-[#5eead4] transition-[width] duration-300" style={{ width: `${hydrated && all.length > 0 ? (done / all.length) * 100 : 0}%` }} />
          </div>
        </div>
      </section>

      {!hydrated ? (
        <p className="py-6 text-center text-[var(--ink-3)]">{t('Loading your workout…')}</p>
      ) : (
        <>
          {guided ? (
            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                data-view-ok
                onClick={() => setStep((current) => Math.max(0, current - 1))}
                disabled={step === 0}
                className="min-h-11 rounded-full border border-[var(--card-line)] px-4 text-sm font-semibold text-[var(--ink)] disabled:opacity-40"
              >
                {t('← Previous')}
              </button>
              <span className="text-sm font-semibold text-[var(--ink-3)]">
                {t('Exercise {0} of {1}', step + 1, exercises.length)}
              </span>
              <button
                type="button"
                data-view-ok
                onClick={() => setStep((current) => Math.min(exercises.length - 1, current + 1))}
                disabled={step >= exercises.length - 1}
                className="min-h-11 rounded-full border border-[var(--card-line)] px-4 text-sm font-semibold text-[var(--ink)] disabled:opacity-40"
              >
                {t('Next →')}
              </button>
            </div>
          ) : null}

          {shown.map((exercise) => {
            const setNumbers = numbers(exercise.sets);
            const exerciseDone = setNumbers.every((setNumber) => sets[setKey(exercise.id, setNumber)]?.done);
            const isCollapsed = !guided && collapsed[exercise.id];
            const hasHow = Boolean(exercise.cue || exercise.instructions || exercise.alternative_exercise_name || exercise.video_url);
            return (
              <section key={exercise.id} className="client-card overflow-hidden" aria-label={exercise.exercise_name}>
                <div className="flex items-center gap-3 p-4">
                  {isSecureLink(exercise.thumbnail_url) ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={exercise.thumbnail_url} alt="" className="h-12 w-12 shrink-0 rounded-xl object-cover" />
                  ) : (
                    <span className="client-tile-brand flex h-12 w-12 shrink-0 items-center justify-center rounded-xl">
                      <Icon name="dumbbell" size={20} />
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    {exercise.group_label ? <p className="client-label">{exercise.group_label}</p> : null}
                    <h2 className="flex items-center gap-2 text-[17px] font-bold text-[var(--ink)]">
                      <span className="truncate">{exercise.exercise_name}</span>
                      {exerciseDone ? (
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--good)] text-white" aria-label={t('All sets done')}>
                          <Icon name="check" size={12} />
                        </span>
                      ) : null}
                    </h2>
                    <p className="text-sm text-[var(--ink-3)]">
                      {exercise.warmup_sets > 0 ? t('{0} warm-up + ', exercise.warmup_sets) : ''}
                      {exercise.sets} {exercise.sets === 1 ? t('set') : t('sets')} · {t(targetOf(exercise))} · ⏱{' '}
                      <span className="font-semibold text-[var(--brand-text)]">{restOf(exercise)}</span> {t('rest')}
                    </p>
                  </div>
                  {guided ? null : (
                    <button
                      type="button"
                      onClick={() => setCollapsed((current) => ({ ...current, [exercise.id]: !current[exercise.id] }))}
                      aria-expanded={!isCollapsed}
                      aria-label={isCollapsed ? t('Show {0}', exercise.exercise_name) : t('Hide {0}', exercise.exercise_name)}
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[var(--ink-3)] hover:bg-[var(--brand-tint)]"
                    >
                      <Icon name="chevronDown" size={20} className={`transition ${isCollapsed ? '-rotate-90' : ''}`} />
                    </button>
                  )}
                </div>

                {isCollapsed ? null : (
                  <div className="space-y-2 border-t border-[var(--card-line)] px-4 pb-4 pt-3">
                    {hasHow ? (
                      <details open={guided} className="group pb-1 text-sm">
                        <summary className="inline-flex min-h-9 cursor-pointer items-center gap-1 font-semibold text-[var(--brand-text)]">
                          {t('How to do it')}
                          <Icon name="chevronDown" size={14} className="transition group-open:rotate-180" />
                        </summary>
                        <div className="space-y-2 pb-2 pt-1 text-[var(--ink-2)]">
                          {exercise.cue ? <p>{exercise.cue}</p> : null}
                          {exercise.instructions ? <p className="whitespace-pre-line">{exercise.instructions}</p> : null}
                          {exercise.alternative_exercise_name ? <p>{t('Swap option: {0}', exercise.alternative_exercise_name)}</p> : null}
                          <ExerciseVideo src={exercise.video_url} thumbnail={exercise.thumbnail_url} name={exercise.exercise_name} />
                        </div>
                      </details>
                    ) : null}
                    <div className="grid grid-cols-[2rem_1fr_1fr_3rem] gap-2 px-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-3)]" aria-hidden="true">
                      <span>{t('Set')}</span>
                      <span>{t('Reps')}</span>
                      <span>{t('Weight · {0}', unit)}</span>
                      <span />
                    </div>
                    {setNumbers.map((setNumber) => {
                      const key = setKey(exercise.id, setNumber);
                      const value = sets[key];
                      if (!value) return null;
                      const lastWeight = lastWeightFor(lastWeights.get(exercise.id), setNumber);
                      const error = errors[key];
                      const field =
                        'h-11 w-full min-w-0 rounded-xl border px-2 text-center text-base font-semibold tabular-nums text-[var(--ink)] placeholder:font-normal placeholder:text-[var(--ink-3)] focus:outline-2 focus:outline-[var(--brand)]';
                      return (
                        <div key={key} className={`space-y-1.5 rounded-2xl px-1 py-1.5 transition-colors ${value.done ? 'bg-[var(--brand-tint)]' : ''}`}>
                          <div className="grid grid-cols-[2rem_1fr_1fr_3rem] items-center gap-2">
                            <span className="text-center text-sm font-bold text-[var(--ink-2)]">{setNumber}</span>
                            <input
                              id={`${key}-reps`}
                              type="text"
                              inputMode="numeric"
                              aria-label={t('Set {0} reps', setNumber)}
                              placeholder={exercise.reps}
                              value={value.reps}
                              onChange={(event) => change(key, { reps: event.target.value })}
                              onBlur={() => saveTyped(exercise, setNumber)}
                              className={`${field} ${asking === key ? 'border-[var(--brand)]' : 'border-[var(--card-line)]'}`}
                            />
                            <input
                              type="text"
                              inputMode="decimal"
                              aria-label={t('Set {0} weight in {1}', setNumber, unit)}
                              placeholder={lastWeight === null ? '–' : String(lastWeight)}
                              value={value.weight}
                              onChange={(event) => change(key, { weight: event.target.value })}
                              onBlur={() => saveTyped(exercise, setNumber)}
                              className={`${field} border-[var(--card-line)]`}
                            />
                            <button
                              type="button"
                              onClick={() => tick(exercise, setNumber)}
                              aria-pressed={value.done}
                              aria-label={value.done ? t('Set {0} done. Tap to undo', setNumber) : t('Tick set {0} done', setNumber)}
                              className={`flex h-11 w-12 items-center justify-center rounded-xl border-2 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand)] ${
                                value.done ? 'bg-primary border-transparent text-white' : 'border-[var(--card-line)] text-[var(--ink-3)] hover:border-[var(--brand)]'
                              }`}
                            >
                              <Icon name="check" size={20} />
                            </button>
                          </div>
                          {exercise.ask_rpe && value.done ? (
                            <label className="flex items-center justify-end gap-2 pr-1 text-sm text-[var(--ink-3)]">
                              {t('How hard? (RPE)')}
                              <select
                                value={value.rpe}
                                onChange={(event) => {
                                  const next = { ...value, rpe: event.target.value, synced: false };
                                  setSets((current) => ({ ...current, [key]: next }));
                                  void push(key, next);
                                }}
                                className="h-9 rounded-lg border border-[var(--card-line)] px-2 text-[var(--ink)]"
                              >
                                <option value="">–</option>
                                {numbers(10).map((rating) => (
                                  <option key={rating} value={String(rating)}>
                                    {rating}
                                  </option>
                                ))}
                              </select>
                            </label>
                          ) : null}
                          {asking === key ? (
                            <p role="alert" className="px-1 text-sm font-semibold text-[var(--brand-text)]">
                              {t('Enter your reps for this set, then tick it.')}
                            </p>
                          ) : error ? (
                            <p role="alert" className="px-1 text-sm text-[var(--bad-text)]">
                              {t(error)}
                            </p>
                          ) : null}
                        </div>
                      );
                    })}
                    {guided && exerciseDone && step < exercises.length - 1 ? (
                      <button
                        type="button"
                        data-view-ok
                        onClick={() => setStep((current) => current + 1)}
                        className="bg-primary mt-2 flex min-h-12 w-full items-center justify-center rounded-full font-bold text-white"
                      >
                        {t('Next exercise →')}
                      </button>
                    ) : null}
                  </div>
                )}
              </section>
            );
          })}
          <div aria-hidden="true" className={rest ? 'h-48' : 'h-28'} />
        </>
      )}

      <footer className="fixed inset-x-0 bottom-0 z-40 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] print:hidden">
        <div className="mx-auto max-w-xl">
          {rest && left !== null ? (
            <RestBar
              left={left}
              total={rest.total}
              paused={rest.pausedLeft !== null}
              muted={active?.muted ?? false}
              onPause={() => updateActive((current) => (current.rest ? { ...current, rest: toggleRest(current.rest, Date.now()) } : current))}
              onAdd={() => updateActive((current) => (current.rest ? { ...current, rest: addRest(current.rest, 15) } : current))}
              onSkip={() => updateActive((current) => ({ ...current, rest: null }))}
              onMute={() => updateActive((current) => ({ ...current, muted: !current.muted }))}
            />
          ) : null}
          <div className="rounded-[28px] border border-[var(--card-line)] bg-[var(--tabbar)] p-2 shadow-[0_10px_30px_rgba(0,0,0,0.25)] backdrop-blur-xl">
            <p className="flex items-center justify-center gap-1.5 pb-1.5 pt-0.5 text-xs font-semibold text-[var(--ink-3)]" role="status">
              <Icon name="check" size={13} className="text-[var(--good)]" />
              {t('All changes saved on device{0}', hydrated && pending > 0 ? t(' · {0} waiting to sync', pending) : '')}
            </p>
            <button
              type="button"
              onClick={finish}
              disabled={!hydrated || done === 0}
              className="bg-primary flex min-h-12 w-full items-center justify-center gap-2 rounded-full font-bold text-white disabled:opacity-50"
            >
              <Icon name="check" size={18} />
              {t('Log workout')}
            </button>
          </div>
        </div>
      </footer>

      <FinishSheet summary={summary} unit={unit} onDone={close} onKeepLogging={() => setSummary(null)} />
    </>
  );
}
