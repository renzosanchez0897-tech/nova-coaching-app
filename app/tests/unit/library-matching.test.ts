import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildImportPlan } from '@/lib/import/plan';
import type { ImportPlan, ImportReader } from '@/lib/import/types';
import { readZip } from '@/lib/import/zip';
import { writeZip } from '../import/zip-writer';

// How names match the library: case and spaces do not matter, a match is reused and not created, a new name is created,
// and the counts add up. Foods: an exact name, then the account's alias, then no match (kept as text). Invented fixtures.

const SAMPLE = readZip(new Uint8Array(readFileSync(path.resolve(process.cwd(), 'public', 'templates', 'import-sample.zip')))).files;
const SOURCE = 'match-2026';
const TODAY = '2026-11-19';

// The library: a starter exercise, an account exercise, and a starter exercise the sample uses. Foods: three, and two
// aliases for names that are not an exact library name.
const reader: ImportReader = {
  clients: async () => [],
  exerciseNames: async () => ['Barbell bench press', 'Fixture press', 'Romanian deadlift'],
  forms: async () => [],
  foods: async () => [
    { id: 'f-yogurt', name: 'Greek yogurt, plain' },
    { id: 'f-rice', name: 'Rice, white, long-grain, cooked' },
    { id: 'f-egg', name: 'Egg white, raw' },
  ],
  supplements: async () => [],
  habitAnswers: async () => [],
  coachNotes: async () => [],
  foodAliases: async () => [
    { alias: 'cooked rice', food_id: 'f-rice' },
    { alias: 'egg white', food_id: 'f-egg' },
  ],
};

function zipWith(replace: Record<string, string>) {
  const files: Record<string, Uint8Array | string> = Object.fromEntries(SAMPLE);
  for (const [name, text] of Object.entries(replace)) files[name] = text;
  return writeZip(files);
}

const plan = (replace: Record<string, string>): Promise<ImportPlan> =>
  buildImportPlan({ zip: zipWith(replace), source: SOURCE, today: TODAY, reader, allowUnder18ExternalIds: [] });

const EXERCISE_HEADER = 'external_id,name,muscle_group,equipment,cue';

const oneProgram = (exercises: { exercise_name: string }[]) =>
  JSON.stringify({
    programs: [{
      external_id: 'PRG-M', client_external_id: 'SC-001', name: 'Match block', starts_on: '2026-09-07', ends_on: null,
      weeks: [{
        week_number: 1,
        days: [{
          day_number: 1, title: null, notes: null,
          exercises: exercises.map((item, index) => ({ position: index, sets: 3, reps: '8', rest_seconds: 90, notes: null, ...item })),
        }],
      }],
    }],
  });

const oneMealPlan = (items: { food_name: string; grams: number }[]) =>
  JSON.stringify({
    plans: [{
      external_id: 'NP-M', client_external_id: 'SC-001', starts_on: '2026-09-01',
      targets: { kcal: 2000, protein_g: 150, carbs_g: 200, fat_g: 60 },
      meals: [{ position: 0, name: 'Lunch', items }],
    }],
  });

const createdNames = (result: ImportPlan) => result.payload.exercises.map((item) => item.name);

describe('exercises: a name matches the library in any case, and spaces at the ends or inside do not matter', () => {
  it('a name that differs only in case or in spaces is reused, not created', async () => {
    const result = await plan({
      'exercises.csv': [EXERCISE_HEADER, 'EX-1,  barbell   BENCH press ,Chest,Barbell,A cue.', 'EX-2,fixture PRESS,Chest,,'].join('\n') + '\n',
    });
    expect(result.matching.exercises).toEqual({ rows: 2, matched: 2, created: 0 });
    expect(createdNames(result)).not.toContain('Barbell bench press');
    expect(createdNames(result)).not.toContain('Fixture press');
    expect(result.exercisesToCreate).not.toContain('Fixture press');
  });

  it('a program refers to a library exercise in another spelling, and the copy keeps the library name', async () => {
    const result = await plan({
      'programs.json': oneProgram([{ exercise_name: 'BARBELL bench  press' }, { exercise_name: '  fixture press ' }]),
    });
    expect(result.canApply).toBe(true);
    const names = result.payload.programs[0].weeks[0].days[0].exercises.map((item) => item.exercise_name);
    expect(names).toEqual(['Barbell bench press', 'Fixture press']);
  });

  it('a new name is created, and counted as created with its muscle group', async () => {
    const result = await plan({
      'exercises.csv': [EXERCISE_HEADER, 'EX-3,Brand new lift,Legs,,'].join('\n') + '\n',
    });
    expect(result.matching.exercises).toEqual({ rows: 1, matched: 0, created: 1 });
    expect(result.payload.exercises.find((item) => item.name === 'Brand new lift')?.muscle_group).toBe('Legs');
    expect(result.exercisesToCreate).toContain('Brand new lift');
  });

  it('matched and created add up to the rows that pass', async () => {
    const result = await plan({
      'exercises.csv': [
        EXERCISE_HEADER,
        'EX-1,barbell bench press,Chest,,',
        'EX-2,FIXTURE press,Chest,,',
        'EX-3,Brand new lift,Legs,,',
        'EX-4,  brand NEW lift ,Back,,',
      ].join('\n') + '\n',
    });
    expect(result.matching.exercises.rows).toBe(result.counts.exercises.ready);
    expect(result.matching.exercises.matched + result.matching.exercises.created).toBe(result.matching.exercises.rows);
    expect(result.matching.exercises).toEqual({ rows: 3, matched: 2, created: 1 });
  });

  it('a repeated name keeps its first row and is reported; it is not merged', async () => {
    const result = await plan({
      'exercises.csv': [EXERCISE_HEADER, 'EX-3,Brand new lift,Legs,,', 'EX-4,  brand NEW lift ,Back,,'].join('\n') + '\n',
    });
    const duplicate = result.issues.find((item) => item.file === 'exercises.csv' && item.code === 'duplicate_name');
    expect(duplicate?.row).toBe(3);
    expect(result.payload.exercises.filter((item) => item.name === 'Brand new lift')).toEqual([
      { name: 'Brand new lift', muscle_group: 'Legs', equipment: null, cue: null },
    ]);
    expect(result.matching.exercises.created).toBe(1);
  });
});

describe('foods: an exact name, then the account alias, then no match (kept as text)', () => {
  it('each meal item resolves by exact name, by alias, or is kept as text, and the three counts add up', async () => {
    const result = await plan({
      'nutrition_plans.json': oneMealPlan([
        { food_name: 'greek   YOGURT, plain ', grams: 200 },
        { food_name: 'Cooked rice', grams: 150 },
        { food_name: 'Egg white', grams: 100 },
        { food_name: 'Mystery stew', grams: 200 },
      ]),
    });
    expect(result.canApply).toBe(true);
    expect(result.matching.foods).toEqual({ rows: 4, matched: 1, matchedByAlias: 2, keptAsText: 1, created: 0 });
    const { matched, matchedByAlias, keptAsText, rows } = result.matching.foods;
    expect(matched + matchedByAlias + keptAsText).toBe(rows);
    const items = result.payload.meal_plans[0].meals[0].items;
    expect(items.map((item) => item.food_id)).toEqual(['f-yogurt', 'f-rice', 'f-egg', null]);
    expect(result.issues.some((item) => item.code === 'food_not_in_library' && item.severity === 'warning')).toBe(true);
  });

  it('the import never creates a food: the food count of created is zero', async () => {
    const result = await plan({ 'nutrition_plans.json': oneMealPlan([{ food_name: 'Mystery stew', grams: 200 }]) });
    expect(result.matching.foods.created).toBe(0);
    expect(result.matching.foods.keptAsText).toBe(1);
  });
});
