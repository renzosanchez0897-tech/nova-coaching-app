import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildImportPlan } from '@/lib/import/plan';
import { readZip } from '@/lib/import/zip';
import type { ImportReader } from '@/lib/import/types';
import { writeZip } from '../import/zip-writer';

// The planner with a fake reader: no database. Each case builds a zip from the sample with one change.

const SAMPLE = readZip(new Uint8Array(readFileSync(path.resolve(process.cwd(), 'public/templates/import-sample.zip')))).files;
const TEMPLATES = path.resolve(process.cwd(), 'templates', 'import-sample');
const TODAY = '2026-11-19';

const reader: ImportReader = {
  clients: async () => [],
  exerciseNames: async () => ['Romanian deadlift'],
  forms: async () => [],
  foods: async () => [{ id: '11111111-1111-4111-8111-111111111111', name: 'Greek yogurt, plain' }],
  supplements: async () => [],
  habitAnswers: async () => [],
  coachNotes: async () => [],
  foodAliases: async () => [],
};

function zipWith(changes: { replace?: Record<string, string>; remove?: string[]; add?: Record<string, string> }): Uint8Array {
  const files: Record<string, Uint8Array | string> = Object.fromEntries(SAMPLE);
  for (const name of changes.remove ?? []) delete files[name];
  for (const [name, text] of Object.entries({ ...(changes.replace ?? {}), ...(changes.add ?? {}) })) files[name] = text;
  return writeZip(files);
}

const template = (name: string): string => readFileSync(path.join(TEMPLATES, name), 'utf8');

const plan = (zip: Uint8Array, allow: string[] = []) => buildImportPlan({ zip, source: 'unit-2026', today: TODAY, reader, allowUnder18ExternalIds: allow });

describe('the sample, planned with no existing data', () => {
  it('is ready, counts each type, lists the new library names, and matches a food that is in the library', async () => {
    const result = await plan(writeZip(Object.fromEntries(SAMPLE)));
    expect(result.canApply).toBe(true);
    expect(result.counts.nutrition_targets.ready).toBe(1);
    expect(result.counts.meal_plans.ready).toBe(1);
    // The sample has a Snack meal and a third breakfast item now, so the item counts are 3, 2 and 1.
    expect(result.payload.meal_plans[0].meals.map((meal) => meal.items.length)).toEqual([3, 2, 1]);
    expect(result.payload.meal_plans[0].day_type).toBe('training');
    expect(result.payload.meal_plans[0].notes).toContain('Sample note');
    expect(result.payload.meal_plans[0].meals[0].notes).toBe('Eat within an hour of waking.');
    expect(result.payload.meal_plans[0].meals[0].items[2]).toMatchObject({ grams: null, count_unit: 'piece', count: 2 });
    expect(result.payload.meal_plans[0].meals[2].items[0]).toMatchObject({ grams: null, count_unit: 'serving', count: 1 });
    expect(result.payload.programs[0].description).toContain('Sample description');
    expect(result.counts.supplement_assignments.ready).toBe(2);
    expect(result.payload.supplement_assignments.map((item) => item.external_id)).toEqual(['SA-001', 'SA-002']);
    expect(result.counts.habit_answers.ready).toBe(3);
    expect(result.payload.habit_answers.map((item) => item.answer_number)).toEqual([null, 2.5, null]);
    expect(result.payload.meal_plans[0].meals[0].items[0].food_id).toBe('11111111-1111-4111-8111-111111111111');
    expect(result.payload.meal_plans[0].meals[0].items[1].food_id).toBeNull();
    expect(result.issues.some((item) => item.code === 'food_not_in_library')).toBe(true);
    expect(result.exercisesToCreate.sort()).toEqual(['Bench press', 'Goblet squat', 'Sample unassigned lift', 'Seated row']);
    expect(result.payload.supplements.map((item) => item.name)).toEqual(['Vitamin D3', 'Omega-3']);
  });
});

describe('nutrition logs and workout logs: parsed, matched by name, and a missing exercise is listed', () => {
  it('reads both logs, marks an unknown exercise as a placeholder, and refuses a log dated in the future', async () => {
    const zip = zipWith({
      add: {
        'nutrition_logs.csv': 'external_id,client_external_id,log_date,meal_name,food_name,grams\nNL-1,SC-001,2026-09-02,Breakfast,"Greek yogurt, plain",200\nNL-2,SC-001,2026-12-01,Lunch,Rice,100\n',
        'workout_logs.csv': 'external_id,client_external_id,performed_on,exercise_name,set_number,reps_done,weight,weight_unit\nWL-1,SC-001,2026-09-02,Romanian deadlift,1,8,60,kg\nWL-2,SC-001,2026-09-02,Mystery lift,1,8,,\nWL-3,SC-001,2026-09-02,Romanian deadlift,2,8,60,\n',
      },
    });
    const result = await plan(zip);
    expect(result.payload.nutrition_logs.map((log) => log.external_id)).toEqual(['NL-1']);
    expect(result.issues.some((item) => item.file === 'nutrition_logs.csv' && item.code === 'future_date')).toBe(true);
    expect(result.payload.workout_logs.map((log) => log.external_id).sort()).toEqual(['WL-1', 'WL-2']);
    expect(result.payload.exercises.map((item) => item.name)).toContain('Mystery lift');
    expect(result.issues.some((item) => item.file === 'workout_logs.csv' && item.code === 'required')).toBe(true);
  });
});

describe('unsupported and unknown files, and the files the format does not define', () => {
  it('lists the habit assignments and a meal_plans.json as not supported, and warns about an unknown file', async () => {
    const result = await plan(zipWith({
      add: {
        'habit_assignments.csv': 'external_id,client_external_id\nHA-1,SC-001\n',
        'meal_plans.json': '{"plans": []}',
        'notes.txt': 'hello',
      },
    }));
    const files = result.unsupported.map((item) => item.file);
    expect(files).toEqual(expect.arrayContaining(['habit_assignments.csv', 'meal_plans.json']));
    expect(files).not.toContain('supplement_assignments.csv');
    expect(result.issues.some((item) => item.file === 'notes.txt' && item.code === 'unknown_file_ignored')).toBe(true);
    expect(result.canApply).toBe(true);
  });
});

describe('row problems: skipped, reported, and the rest still plans', () => {
  it('a duplicate email, an unknown client in body metrics, and a bad unit are each one row error', async () => {
    const clients = `${template('clients.csv').trim()}\nSC-004,Another Person,sample.a@example.test,,1992-01-01,,,,,kg,,,,\n`;
    const metrics = `${template('body_metrics.csv').trim()}\nBM-900,SC-999,weight,2026-09-02,70,kg\nBM-901,SC-001,weight,2026-09-03,70,stone\n`;
    const result = await plan(zipWith({ replace: { 'clients.csv': clients, 'body_metrics.csv': metrics } }));
    expect(result.issues.some((item) => item.code === 'duplicate_email' && item.file === 'clients.csv')).toBe(true);
    expect(result.issues.some((item) => item.code === 'unknown_client' && item.row === 10)).toBe(true);
    expect(result.issues.some((item) => item.file === 'body_metrics.csv' && item.row === 11 && item.code === 'bad_unit')).toBe(true);
    expect(result.counts.body_metrics.ready).toBe(8);
    expect(result.payload.clients.map((client) => client.external_id)).toEqual(['SC-001', 'SC-002', 'SC-003']);
  });

  it('an under-18 client is refused by default and imported when its external_id is on the list', async () => {
    const clients = `${template('clients.csv').trim()}\nSC-010,Minor Brother,minor.one@example.test,,2015-03-03,male,,,,kg,,,,\n`;
    const zip = zipWith({ replace: { 'clients.csv': clients } });
    const refused = await plan(zip);
    expect(refused.issues.some((item) => item.code === 'under_minimum' && item.row === 5)).toBe(true);
    expect(refused.payload.clients.some((client) => client.external_id === 'SC-010')).toBe(false);
    const allowed = await plan(zip, ['SC-010']);
    expect(allowed.issues.some((item) => item.code === 'under_18_override' && item.row === 5)).toBe(true);
    expect(allowed.payload.clients.find((client) => client.external_id === 'SC-010')?.birth_date).toBe('2015-03-03');
  });

  it('a client with no birth date is ready and flagged needs_dob, with a warning', async () => {
    const result = await plan(writeZip(Object.fromEntries(SAMPLE)));
    const sampleB = result.payload.clients.find((client) => client.external_id === 'SC-002');
    expect(sampleB?.needs_dob).toBe(true);
    expect(sampleB?.birth_date).toBeNull();
    expect(result.issues.some((item) => item.code === 'missing_birth_date')).toBe(true);
  });
});

describe('files that refuse the whole import', () => {
  it('a file that is not a zip is refused, and so is a zip missing a required file', async () => {
    const notZip = await plan(new TextEncoder().encode('this is not a zip'));
    expect(notZip.canApply).toBe(false);
    expect(notZip.fileProblems[0].code).toBe('not_a_zip');
    const missing = await plan(zipWith({ remove: ['forms.json'] }));
    expect(missing.canApply).toBe(false);
    expect(missing.fileProblems.some((item) => item.code === 'missing_file' && item.file === 'forms.json')).toBe(true);
  });
});

describe('no personal data in what the planner reports', () => {
  it('no issue message names a person, an email, a phone, a birth date or a goal', async () => {
    const clients = `${template('clients.csv').trim()}\nSC-010,Minor Brother,minor.one@example.test,+1 555 0199,2015-03-03,male,,Lose a lot of weight,,kg,,,,\n`;
    const result = await plan(zipWith({ replace: { 'clients.csv': clients } }));
    const text = JSON.stringify(result.issues);
    for (const personal of ['Minor Brother', 'minor.one@example.test', '555 0199', '2015-03-03', 'Lose a lot of weight', 'Sample Client']) {
      expect(text).not.toContain(personal);
    }
  });
});

describe('an email that belongs to another client is a conflict: the row is reported and not written', () => {
  it('reports email_conflict for the row, leaves it and its dependent rows out, and plans the other rows', async () => {
    const withExisting: ImportReader = {
      ...reader,
      clients: async () => [{ id: 'existing-1', import_source: null, external_id: null, email: 'sample.a@example.test', status: 'invited' }],
    };
    const result = await buildImportPlan({ zip: writeZip(Object.fromEntries(SAMPLE)), source: 'unit-2026', today: TODAY, reader: withExisting });
    expect(result.issues.some((item) => item.code === 'email_conflict' && item.file === 'clients.csv' && item.row === 2)).toBe(true);
    expect(result.payload.clients.map((client) => client.external_id)).toEqual(['SC-002', 'SC-003']);
    expect(result.clients).toEqual({ new: 2, matched: 0 });
    expect(result.payload.body_metrics.some((metric) => metric.client_external_id === 'SC-001')).toBe(false);
  });
});
