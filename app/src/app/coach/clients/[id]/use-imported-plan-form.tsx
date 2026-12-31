'use client';

import { useState, useSyncExternalStore, useTransition } from 'react';
import {
  previewImportedMealPlan,
  previewImportedProgram,
  applyImportedMealPlan,
  applyImportedProgram,
} from '@/app/_actions/imported-plans';
import { buttonClass, inputClass, secondaryButtonClass } from '@/components/styles';
import { localIsoDate } from '@/lib/dates';
import {
  mealConfirmation,
  problemLine,
  programConfirmation,
  type Blocked,
  type MealOutcome,
  type ProgramOutcome,
} from '@/lib/imported-plans';
import { useT } from '#language';

const subscribeToNothing = () => () => {};

type Stage = 'start' | 'confirm' | 'done';

// "Use as current plan" for one imported program or meal plan. The coach gives a start date, reviews what will be
// created (or the list of what blocks it), and confirms. Nothing is sent to the client.
export function UseImportedPlanForm({
  clientId,
  kind,
  sourceId,
  sourceName,
}: {
  clientId: string;
  kind: 'program' | 'meal_plan';
  sourceId: string;
  sourceName: string;
}) {
  const t = useT();
  // The default date is the coach's device date; the server cannot know it.
  const deviceToday = useSyncExternalStore(subscribeToNothing, () => localIsoDate(), () => '');
  const [chosenDate, setChosenDate] = useState<string | null>(null);
  const [stage, setStage] = useState<Stage>('start');
  const [outcome, setOutcome] = useState<ProgramOutcome | MealOutcome | null>(null);
  const [pending, startTransition] = useTransition();
  const date = chosenDate ?? deviceToday;

  function review() {
    startTransition(async () => {
      const result =
        kind === 'program'
          ? await previewImportedProgram(clientId, sourceId, date)
          : await previewImportedMealPlan(clientId, sourceId, date);
      setOutcome(result);
      if (result.ok) setStage('confirm');
    });
  }

  function confirm() {
    startTransition(async () => {
      const result =
        kind === 'program'
          ? await applyImportedProgram(clientId, sourceId, date)
          : await applyImportedMealPlan(clientId, sourceId, date);
      setOutcome(result);
      if (result.ok) setStage('done');
    });
  }

  function startAgain() {
    setOutcome(null);
    setStage('start');
  }

  const blockedLists = (blocked: Blocked) => (
    <div className="space-y-2 text-sm text-red-800">
      <p role="alert">{t(blocked.message)}</p>
      {blocked.unmatched.length > 0 ? (
        <p>
          {kind === 'program' ? t('Exercises not in the library') : t('Foods not in the food library')}: {blocked.unmatched.join(', ')}.
        </p>
      ) : null}
      {blocked.countItems.length > 0 ? (
        <p>{t('Items given as a count, which the app cannot copy yet: {0}.', blocked.countItems.join(', '))}</p>
      ) : null}
      {blocked.problems.length > 0 ? (
        <ul className="list-disc space-y-1 pl-5">
          {blocked.problems.map((problem, index) => (
            <li key={index}>{t(problemLine(problem))}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );

  if (stage === 'done' && outcome?.ok && outcome.committed) {
    return (
      <div className="space-y-2 text-sm text-neutral-800" aria-live="polite">
        {'workouts' in outcome ? (
          <>
            <p>
              {t('Created {0} workouts and {1} assignments. Nothing was sent to the client.', outcome.workouts, outcome.assignments)}
            </p>
            <ul className="list-disc space-y-1 pl-5">
              {outcome.items.map((item) => (
                <li key={item.name}>
                  {item.name} · {item.assignedOn}
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p>
            {t('The current plan is now this one, from {0}: {1} kcal, {2} meals and {3} items. {4} Nothing was sent to the client.', date, outcome.target.kcal, outcome.meals, outcome.items, outcome.endedPlanId ? t('The old plan ended on that date and is kept as history.') : t('There was no plan to end.'))}
          </p>
        )}
        <button type="button" className={secondaryButtonClass} onClick={startAgain}>
          {t('Start again')}
        </button>
      </div>
    );
  }

  if (stage === 'confirm' && outcome?.ok && !outcome.committed) {
    const lines = 'workouts' in outcome ? programConfirmation(outcome, sourceName) : mealConfirmation(outcome);
    return (
      <div className="space-y-3 text-sm text-neutral-800">
        {lines.map((line) => (
          <p key={line}>{t(line)}</p>
        ))}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={buttonClass} disabled={pending} onClick={confirm}>
            {pending ? t('Working...') : t('Confirm')}
          </button>
          <button type="button" className={secondaryButtonClass} disabled={pending} onClick={startAgain}>
            {t('Change the date')}
          </button>
        </div>
      </div>
    );
  }

  return (
    <details className="space-y-3">
      <summary className="cursor-pointer text-sm font-medium text-primary">{t('Use as current plan')}</summary>
      <div className="mt-3 space-y-3">
        <label className="block space-y-1 text-sm text-neutral-800">
          <span>{t('Start date')}</span>
          <input
            type="date"
            value={date}
            onChange={(event) => setChosenDate(event.target.value)}
            className={inputClass}
          />
        </label>
        {outcome && !outcome.ok ? blockedLists(outcome) : null}
        <button type="button" className={buttonClass} disabled={pending || date === ''} onClick={review}>
          {pending ? t('Checking...') : t('Review')}
        </button>
      </div>
    </details>
  );
}
