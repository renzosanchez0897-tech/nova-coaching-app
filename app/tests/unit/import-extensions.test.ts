import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildImportPlan } from '@/lib/import/plan';
import type { ImportIssue, ImportReader } from '@/lib/import/types';
import { readZip } from '@/lib/import/zip';
import { writeZip } from '../import/zip-writer';

// The import extensions, planned without a database: each new field and file has a valid case and a refused case.
// Invented fixtures only. The reader stands in for the account: one existing client, one library supplement, one habit
// answer under another id.

const SAMPLE = readZip(new Uint8Array(readFileSync(path.resolve(process.cwd(), 'public', 'templates', 'import-sample.zip')))).files;
const TODAY = '2026-11-19';
const SOURCE = 'unit-2026';

const reader: ImportReader = {
  clients: async () => [{ id: 'c-existing', import_source: SOURCE, external_id: 'SC-001', email: null, status: 'imported' }],
  exerciseNames: async () => ['Romanian deadlift', 'Bench press', 'Seated row', 'Goblet squat'],
  forms: async () => [],
  foods: async () => [{ id: '11111111-1111-4111-8111-111111111111', name: 'Greek yogurt, plain' }],
  supplements: async () => [{ id: 'sup-db', name: 'Magnesium', import_source: null, external_id: null }],
  habitAnswers: async () => [
    { client_id: 'c-existing', log_date: '2026-09-07', question_text: 'Did you sleep seven hours or more?', import_source: 'other', external_id: 'OLD-1' },
  ],
  coachNotes: async () => [],
  foodAliases: async () => [],
};

// The sample, with the named files replaced.
function zipWith(replace: Record<string, string>) {
  const files: Record<string, Uint8Array | string> = Object.fromEntries(SAMPLE);
  for (const [name, text] of Object.entries(replace)) files[name] = text;
  return writeZip(files);
}

const plan = (replace: Record<string, string>) =>
  buildImportPlan({ zip: zipWith(replace), source: SOURCE, today: TODAY, reader, allowUnder18ExternalIds: [] });

const errorsIn = (issues: ImportIssue[], file: string) => issues.filter((item) => item.file === file && item.severity === 'error');

// A nutrition plan file with one plan, and the given meals.
const plansWith = (overrides: Record<string, unknown>, meals: unknown[]) =>
  JSON.stringify({
    plans: [{
      external_id: 'NP-T', client_external_id: 'SC-001', starts_on: '2026-09-01',
      targets: { kcal: 2000, protein_g: 150, carbs_g: 200, fat_g: 60 }, meals, ...overrides,
    }],
  });
const oneMeal = (items: unknown[], extra: Record<string, unknown> = {}) => [{ position: 0, name: 'Breakfast', items, ...extra }];

const ASSIGN_HEADER = 'external_id,client_external_id,supplement_external_id,supplement_name,dose,timing,starts_on,ends_on';
const assignments = (...rows: string[]) => [ASSIGN_HEADER, ...rows].join('\n') + '\n';
const HABIT_HEADER = 'external_id,client_external_id,log_date,question,answer';
const habits = (...rows: string[]) => [HABIT_HEADER, ...rows].join('\n') + '\n';

describe('meal plan items: grams, or a count in pieces or servings', () => {
  it('a count with a unit needs no grams, and is kept as written', async () => {
    const result = await plan({
      'nutrition_plans.json': plansWith({}, oneMeal([{ food_name: 'Whole egg, boiled', count_unit: 'piece', count: 2 }])),
    });
    expect(result.canApply).toBe(true);
    expect(result.payload.meal_plans[0].meals[0].items[0]).toMatchObject({ grams: null, count_unit: 'piece', count: 2 });
  });

  it('grams and a count together are both kept', async () => {
    const result = await plan({
      'nutrition_plans.json': plansWith({}, oneMeal([{ food_name: 'Rice', grams: 150, count_unit: 'serving', count: 1 }])),
    });
    expect(result.canApply).toBe(true);
    expect(result.payload.meal_plans[0].meals[0].items[0]).toMatchObject({ grams: 150, count_unit: 'serving', count: 1 });
  });

  it('an item with neither grams nor a count is refused, with the rule named', async () => {
    const result = await plan({ 'nutrition_plans.json': plansWith({}, oneMeal([{ food_name: 'Egg' }])) });
    const errors = errorsIn(result.issues, 'nutrition_plans.json');
    expect(errors.some((item) => item.message.includes('needs grams, or count_unit and count'))).toBe(true);
    expect(result.payload.meal_plans).toEqual([]);
  });

  it('an unknown count unit is refused', async () => {
    const result = await plan({ 'nutrition_plans.json': plansWith({}, oneMeal([{ food_name: 'Egg', count_unit: 'cup', count: 1 }])) });
    expect(errorsIn(result.issues, 'nutrition_plans.json').length).toBeGreaterThan(0);
    expect(result.payload.meal_plans).toEqual([]);
  });

  it('a count without a unit, or a unit without a count, is refused', async () => {
    const onlyCount = await plan({ 'nutrition_plans.json': plansWith({}, oneMeal([{ food_name: 'Egg', count: 2 }])) });
    expect(errorsIn(onlyCount.issues, 'nutrition_plans.json').length).toBeGreaterThan(0);
    const onlyUnit = await plan({ 'nutrition_plans.json': plansWith({}, oneMeal([{ food_name: 'Egg', count_unit: 'piece' }])) });
    expect(errorsIn(onlyUnit.issues, 'nutrition_plans.json').length).toBeGreaterThan(0);
  });

  it('a count of zero is refused, and grams out of range are refused', async () => {
    const zeroCount = await plan({ 'nutrition_plans.json': plansWith({}, oneMeal([{ food_name: 'Egg', count_unit: 'piece', count: 0 }])) });
    expect(errorsIn(zeroCount.issues, 'nutrition_plans.json').length).toBeGreaterThan(0);
    const zeroGrams = await plan({ 'nutrition_plans.json': plansWith({}, oneMeal([{ food_name: 'Rice', grams: 0 }])) });
    expect(errorsIn(zeroGrams.issues, 'nutrition_plans.json').some((item) => item.message.includes('grams must be above 0'))).toBe(true);
  });

  it('a day type other than training or rest is refused; the two allowed values are kept', async () => {
    const bad = await plan({ 'nutrition_plans.json': plansWith({ day_type: 'nights' }, oneMeal([{ food_name: 'Rice', grams: 100 }])) });
    expect(errorsIn(bad.issues, 'nutrition_plans.json').some((item) => item.code === 'bad_value')).toBe(true);
    const rest = await plan({ 'nutrition_plans.json': plansWith({ day_type: 'rest' }, oneMeal([{ food_name: 'Rice', grams: 100 }])) });
    expect(rest.payload.meal_plans[0].day_type).toBe('rest');
  });

  it('a plan note over 1000 characters is refused, and a meal note over 500 is refused', async () => {
    const longPlan = await plan({ 'nutrition_plans.json': plansWith({ notes: 'x'.repeat(1001) }, oneMeal([{ food_name: 'Rice', grams: 100 }])) });
    expect(errorsIn(longPlan.issues, 'nutrition_plans.json').some((item) => item.code === 'too_long')).toBe(true);
    const longMeal = await plan({
      'nutrition_plans.json': plansWith({}, oneMeal([{ food_name: 'Rice', grams: 100 }], { notes: 'x'.repeat(501) })),
    });
    expect(errorsIn(longMeal.issues, 'nutrition_plans.json').some((item) => item.message.includes('a meal note is up to 500'))).toBe(true);
  });
});

describe('program description', () => {
  const programs = (description: string) =>
    JSON.stringify({
      programs: [{ external_id: 'PRG-T', client_external_id: 'SC-001', name: 'Block', starts_on: '2026-09-07', ends_on: null, description, weeks: [] }],
    });

  it('a description is kept up to 2000 characters; one over 2000 is refused', async () => {
    const ok = await plan({ 'programs.json': programs('Three weeks of push and pull.') });
    expect(ok.canApply).toBe(true);
    expect(ok.payload.programs[0].description).toBe('Three weeks of push and pull.');
    const atLimit = await plan({ 'programs.json': programs('x'.repeat(2000)) });
    expect(atLimit.canApply).toBe(true);
    const long = await plan({ 'programs.json': programs('x'.repeat(2001)) });
    expect(errorsIn(long.issues, 'programs.json').some((item) => item.code === 'too_long')).toBe(true);
    expect(long.payload.programs).toEqual([]);
  });
});

describe('supplement assignments', () => {
  it('names its library row by external id, from this file, and is kept', async () => {
    const result = await plan({ 'supplement_assignments.csv': assignments('SA-1,SC-001,SUP-001,,1000 IU,With breakfast,2026-09-01,') });
    expect(result.canApply).toBe(true);
    expect(result.payload.supplement_assignments).toHaveLength(1);
    expect(result.counts.supplement_assignments.ready).toBe(1);
  });

  it('names a supplement by name, from the account library, and is kept', async () => {
    const result = await plan({ 'supplement_assignments.csv': assignments('SA-2,SC-002,,Magnesium,300 mg,,2026-10-01,') });
    expect(result.canApply).toBe(true);
    expect(result.payload.supplement_assignments[0]).toMatchObject({ supplement_name: 'Magnesium', dose: '300 mg' });
  });

  it('a supplement that is not in the library is refused (supplement_not_found), and nothing is kept for it', async () => {
    const result = await plan({ 'supplement_assignments.csv': assignments('SA-3,SC-002,,Unknown thing,1 g,,2026-10-01,') });
    expect(errorsIn(result.issues, 'supplement_assignments.csv').some((item) => item.code === 'supplement_not_found')).toBe(true);
    expect(result.payload.supplement_assignments).toEqual([]);
  });

  it('with neither a supplement id nor a name, a dose, or a valid date, it is refused', async () => {
    const neither = await plan({ 'supplement_assignments.csv': assignments('SA-4,SC-001,,,1 g,,2026-09-01,') });
    expect(errorsIn(neither.issues, 'supplement_assignments.csv').some((item) => item.code === 'required')).toBe(true);
    const noDose = await plan({ 'supplement_assignments.csv': assignments('SA-5,SC-001,SUP-001,,,,2026-09-01,') });
    expect(errorsIn(noDose.issues, 'supplement_assignments.csv').some((item) => item.code === 'required')).toBe(true);
    const badDate = await plan({ 'supplement_assignments.csv': assignments('SA-5b,SC-001,SUP-001,,1 g,,2026-13-01,') });
    expect(errorsIn(badDate.issues, 'supplement_assignments.csv').length).toBeGreaterThan(0);
  });

  it('an end date before the start date is refused', async () => {
    const result = await plan({ 'supplement_assignments.csv': assignments('SA-6,SC-001,SUP-001,,1 g,,2026-09-10,2026-09-01') });
    expect(errorsIn(result.issues, 'supplement_assignments.csv').some((item) => item.code === 'bad_dates')).toBe(true);
  });

  it('two assignments of one supplement to one client, with dates that overlap, are refused in this file', async () => {
    const result = await plan({
      'supplement_assignments.csv': assignments(
        'SA-7,SC-001,SUP-001,,1 g,,2026-09-01,2026-09-30',
        'SA-8,SC-001,SUP-001,,1 g,,2026-09-15,',
      ),
    });
    expect(errorsIn(result.issues, 'supplement_assignments.csv').some((item) => item.code === 'overlap')).toBe(true);
    expect(result.payload.supplement_assignments.map((item) => item.external_id)).toEqual(['SA-7']);
  });

  it('an unknown external id falls back to the name when a name is given', async () => {
    const result = await plan({ 'supplement_assignments.csv': assignments('SA-9,SC-002,SUP-999,Magnesium,1 g,,2026-10-01,') });
    expect(result.canApply).toBe(true);
  });

  it('a client that is not in the file is refused', async () => {
    const result = await plan({ 'supplement_assignments.csv': assignments('SA-10,NOBODY,SUP-001,,1 g,,2026-09-01,') });
    expect(errorsIn(result.issues, 'supplement_assignments.csv').some((item) => item.code === 'unknown_client')).toBe(true);
  });
});

describe('habit answers', () => {
  it('a numeric answer is kept as a number, and a text answer is kept as text', async () => {
    const result = await plan({
      'habit_answers.csv': habits('HA-1,SC-001,2026-09-08,"Water intake, in litres",2.5', 'HA-2,SC-001,2026-09-08,Mood,good'),
    });
    expect(result.canApply).toBe(true);
    expect(result.payload.habit_answers.map((item) => [item.answer_text, item.answer_number])).toEqual([['2.5', 2.5], ['good', null]]);
  });

  it('a blank answer is kept as not given', async () => {
    const result = await plan({ 'habit_answers.csv': habits('HA-3,SC-001,2026-09-08,Did you train today?,') });
    expect(result.payload.habit_answers[0]).toMatchObject({ answer_text: null, answer_number: null });
  });

  it('a second answer to the same question on the same day, in this file, is refused as a duplicate', async () => {
    const result = await plan({
      'habit_answers.csv': habits('HA-4,SC-001,2026-09-08,Mood,good', 'HA-5,SC-001,2026-09-08,Mood,bad'),
    });
    expect(errorsIn(result.issues, 'habit_answers.csv').some((item) => item.code === 'duplicate')).toBe(true);
    expect(result.payload.habit_answers.map((item) => item.external_id)).toEqual(['HA-4']);
  });

  it('an answer the database already holds for that client, day and question, under another id, is refused as a duplicate', async () => {
    const result = await plan({
      'habit_answers.csv': habits('HA-6,SC-001,2026-09-07,Did you sleep seven hours or more?,Yes'),
    });
    expect(errorsIn(result.issues, 'habit_answers.csv').some((item) => item.code === 'duplicate')).toBe(true);
    expect(result.payload.habit_answers).toEqual([]);
  });

  it('the same question on the same day for another client is not a duplicate', async () => {
    const result = await plan({
      'habit_answers.csv': habits('HA-7,SC-002,2026-09-07,Did you sleep seven hours or more?,No'),
    });
    expect(result.canApply).toBe(true);
    expect(result.payload.habit_answers).toHaveLength(1);
  });

  it('a day in the future, a question over 500 characters, and an unknown client are refused', async () => {
    const future = await plan({ 'habit_answers.csv': habits('HA-8,SC-001,2026-12-01,Mood,good') });
    expect(errorsIn(future.issues, 'habit_answers.csv').some((item) => item.code === 'future_date')).toBe(true);
    const long = await plan({ 'habit_answers.csv': habits(`HA-9,SC-001,2026-09-08,${'q'.repeat(501)},yes`) });
    expect(errorsIn(long.issues, 'habit_answers.csv').length).toBeGreaterThan(0);
    const unknown = await plan({ 'habit_answers.csv': habits('HA-10,NOBODY,2026-09-08,Mood,good') });
    expect(errorsIn(unknown.issues, 'habit_answers.csv').some((item) => item.code === 'unknown_client')).toBe(true);
  });
});

describe('workout logs stay in the workout history table', () => {
  it('a workout log row is counted and written as a workout log (the workout_logs history table)', async () => {
    const result = await plan({
      'workout_logs.csv': [
        'external_id,client_external_id,performed_on,exercise_name,set_number,reps_done,weight,weight_unit',
        'WL-1,SC-001,2026-09-02,Romanian deadlift,1,8,60,kg',
      ].join('\n') + '\n',
    });
    expect(result.canApply).toBe(true);
    expect(result.counts.workout_logs.ready).toBe(1);
    expect(result.payload.workout_logs[0]).toMatchObject({ external_id: 'WL-1', exercise_name: 'Romanian deadlift', set_number: 1 });
  });
});
