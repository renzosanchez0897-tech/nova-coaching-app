import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ImportedSections, type ImportedSectionsProps } from '@/app/coach/clients/[id]/imported-sections';
import {
  mealConfirmation,
  parseMealOutcome,
  parseProgramOutcome,
  problemLine,
  programConfirmation,
} from '@/lib/imported-plans';
import type { MealPlanHistory, ProgramHistory } from '@/lib/imported-history';

// The copy outcomes, read into plain values, and the words on the confirmation step. Invented fixtures only.

describe('reading a program outcome', () => {
  it('a preview is read with its counts and dates', () => {
    const outcome = parseProgramOutcome({
      ok: true, committed: false, workouts: 4, assignments: 4, exercises: 5,
      first_date: '2026-12-01', last_date: '2026-12-04', existing_copies: 1, notes_not_copied: 1,
    });
    expect(outcome).toMatchObject({ ok: true, committed: false, workouts: 4, firstDate: '2026-12-01', existingCopies: 1 });
  });

  it('a copy is read with the names and dates of its workouts', () => {
    const outcome = parseProgramOutcome({
      ok: true, committed: true, workouts: 1, assignments: 1, notes_not_copied: 0,
      items: [{ day: 1, name: 'Block, day 1', assigned_on: '2026-12-01' }],
    });
    expect(outcome).toMatchObject({ ok: true, committed: true, items: [{ name: 'Block, day 1', assignedOn: '2026-12-01' }] });
  });

  it('a blocked copy keeps the plain message, the exercise list and the problems', () => {
    const outcome = parseProgramOutcome({
      ok: false, committed: false, reason: 'not_copyable', message: 'Some exercises cannot be copied. Nothing was written.',
      unmatched_exercises: ['Mystery lift'], problems: [{ day: 2, exercise: 'Press', reason: 'The app allows 1 to 10 sets.' }],
    });
    expect(outcome).toEqual({
      ok: false,
      message: 'Some exercises cannot be copied. Nothing was written.',
      unmatched: ['Mystery lift'],
      countItems: [],
      problems: [{ day: 2, exercise: 'Press', reason: 'The app allows 1 to 10 sets.' }],
    });
  });

  it('an answer that is not an object is refused as unreadable', () => {
    expect(parseProgramOutcome(null)).toMatchObject({ ok: false, message: 'The answer could not be read. Nothing was confirmed.' });
  });
});

describe('reading a meal outcome', () => {
  it('a preview is read with the target and the current plan it will end', () => {
    const outcome = parseMealOutcome({
      ok: true, committed: false, start: '2026-12-01', meals: 2, items: 3,
      target: { kcal: 2100, protein_g: 150, carbs_g: 200, fat_g: 60, starts_on: '2026-08-01' },
      current_plan: { kcal_target: 1800, assigned_on: '2026-08-15' },
    });
    expect(outcome).toMatchObject({
      ok: true, committed: false, start: '2026-12-01', target: { kcal: 2100, startsOn: '2026-08-01' },
      currentPlan: { kcalTarget: 1800, assignedOn: '2026-08-15' },
    });
  });

  it('a copy is read with the plan it ended', () => {
    const outcome = parseMealOutcome({
      ok: true, committed: true, plan_id: 'p', ended_plan_id: 'old', meals: 2, items: 3,
      target: { kcal: 2100, protein_g: 150, carbs_g: 200, fat_g: 60, starts_on: '2026-08-01' },
    });
    expect(outcome).toMatchObject({ ok: true, committed: true, endedPlanId: 'old', items: 3 });
  });

  it('a missing target is a plain message, and count items and unmatched foods are listed', () => {
    expect(parseMealOutcome({ ok: false, committed: false, reason: 'no_target', message: 'There is no nutrition target on or before this start date. Add a target for this client first.' }))
      .toMatchObject({ ok: false, message: 'There is no nutrition target on or before this start date. Add a target for this client first.' });
    expect(parseMealOutcome({ ok: false, committed: false, reason: 'not_copyable', message: 'Some foods cannot be copied. Nothing was written.', unmatched_foods: ['Stew'], count_items: ['Egg'] }))
      .toMatchObject({ ok: false, unmatched: ['Stew'], countItems: ['Egg'] });
  });
});

describe('the words on the confirmation step', () => {
  it('a program confirmation names the workouts and dates, says nothing is sent, and warns about earlier copies and notes', () => {
    const lines = programConfirmation(
      {
        committed: false, workouts: 4, assignments: 4, exercises: 5, firstDate: '2026-12-01', lastDate: '2026-12-04',
        existingCopies: 1, notesNotCopied: 1,
      },
      'Strength block',
    );
    expect(lines[0]).toBe('This creates 4 workouts, named "Strength block, day 1" to "Strength block, day 4", and 4 assignments, from 2026-12-01 to 2026-12-04.');
    expect(lines).toContain('Nothing is sent to the client.');
    expect(lines.some((line) => line.includes('1 earlier copy of these workouts'))).toBe(true);
    expect(lines.some((line) => line.includes('1 exercise note is not copied'))).toBe(true);
  });

  it('a meal confirmation says the old plan ends on the start date, and nothing is sent', () => {
    const lines = mealConfirmation({
      committed: false, start: '2026-12-01', meals: 2, items: 3,
      target: { kcal: 2100, proteinG: 150, carbsG: 200, fatG: 60, startsOn: '2026-08-01' },
      currentPlan: { kcalTarget: 1800, assignedOn: '2026-08-15' },
      foodsByAlias: 0,
    });
    expect(lines[0]).toBe("This sets the client's current plan from 2026-12-01: 2100 kcal, 2 meals and 3 items.");
    expect(lines).toContain('The current plan, from 2026-08-15, ends on 2026-12-01. It is kept as history.');
    expect(lines).toContain('Nothing is sent to the client.');
  });

  it('a problem line names the day and the exercise, when it has them', () => {
    expect(problemLine({ day: 2, exercise: 'Press', reason: 'Rest must be 0 to 600 seconds.' })).toBe('Day 2, Press: Rest must be 0 to 600 seconds.');
    expect(problemLine({ day: null, exercise: null, reason: 'This program has no days.' })).toBe('This program has no days.');
  });
});

describe('the copy control on the client page', () => {
  const baseProps: ImportedSectionsProps = {
    profile: null,
    weight: null,
    checkIns: [],
    intakes: [],
    answers: new Map(),
    programs: [{ id: 'prog-1', name: 'Fixture block', starts_on: '2026-09-07', ends_on: null, description: null, weeks: [] } as unknown as ProgramHistory],
    mealPlans: [{ id: 'plan-1', name: 'Fixture plan', starts_on: '2026-09-01', ends_on: null, day_type: null, notes: null, target: null, meals: [] } as unknown as MealPlanHistory],
    workouts: [],
    clientId: 'client-1',
    canUsePlans: false,
    checkInPhotos: null,
    canUploadPhotos: false,
  };

  it('the owner sees the control on the program and on the meal plan', () => {
    const html = renderToStaticMarkup(createElement(ImportedSections, { ...baseProps, canUsePlans: true }));
    expect(html.split('Use as current plan').length - 1).toBe(2);
  });

  it('a team coach sees no control, and the history is still shown', () => {
    const html = renderToStaticMarkup(createElement(ImportedSections, baseProps));
    expect(html).not.toContain('Use as current plan');
    expect(html).toContain('Fixture block');
    expect(html).toContain('Fixture plan');
  });
});
