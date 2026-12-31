import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { ACCOUNT, CLIENT, U, seed } from './fixtures';
import { LIBRARY_SWAP, MIGRATIONS_DIR, asSuperuser, createDatabase, run, superQuery } from './harness';

// 20261118100000_food_exercise_library.sql. The fixture is built the way the app builds it: the seed, a nutrition plan
// with a logged day, workouts and an assignment. So the swap keeps and deletes the starter rows the app really uses.
// The library file is never read here. Only the swap's own SQL runs, and the counts below are the ones the
// migration was built to (maker 2's candidate, approved on 2026-11-18).

let db: PGlite;
let swapSql: string;
let countsBefore: Record<string, number>;
let linksBefore: LinkRow[];

type LinkRow = { kind: string; id: string; exercise_id: string | null };

// The 30 starter exercise names, from 20261110100300_seed_exercises.sql.
const STARTER_EXERCISE_NAMES = [
  'Barbell bench press', 'Dumbbell bench press', 'Push-up', 'Cable chest fly', 'Lat pulldown',
  'Seated cable row', 'Pull-up', 'One-arm dumbbell row', 'Conventional deadlift', 'Barbell overhead press',
  'Dumbbell lateral raise', 'Face pull', 'Rear delt fly', 'Barbell curl', 'Hammer curl',
  'Triceps pushdown', 'Overhead triceps extension', 'Back squat', 'Leg press', 'Romanian deadlift',
  'Leg extension', 'Walking lunge', 'Hip thrust', 'Glute bridge', 'Cable kickback',
  'Plank', 'Dead bug', 'Cable crunch', 'Kettlebell swing', 'Rowing machine intervals',
];

// Starter rows that stay because their names clash with an imported row (decision 4), used or not.
const CLASH_FOODS = ['seed-almonds', 'seed-honey', 'seed-olive-oil', 'seed-cheddar'];
const CLASH_FOOD_NAMES = ['almonds', 'honey', 'olive oil', 'cheddar cheese'];
const CLASH_EXERCISES = [
  'Cable chest fly', 'Lat pulldown', 'Seated cable row', 'Back squat', 'Leg press',
  'Leg extension', 'Hip thrust', 'Cable kickback', 'Plank',
];

// The starter rows left after the swap in this fixture: the clash rows, plus the rows the fixture uses.
// seed-chicken-breast (meal plan) and seed-rice-white (meal log) are in use. Barbell bench press (workout and
// assignment), Barbell curl (workout), Dead bug (workout) and Hammer curl (assignment) are in use.
const KEPT_FOOD_SOURCES = ['seed-almonds', 'seed-cheddar', 'seed-chicken-breast', 'seed-honey', 'seed-olive-oil', 'seed-rice-white'];
const KEPT_EXERCISE_NAMES = [
  ...CLASH_EXERCISES, 'Barbell bench press', 'Barbell curl', 'Dead bug', 'Hammer curl',
];

// The imported rows the migration inserts: 837 foods, and 460 exercises (412 rows, plus 48 numbered duplicates
// kept from when each had its own video link).
const IMPORTED_FOOD_COUNT = 837;
const IMPORTED_EXERCISE_COUNT = 460;
const IMPORTED_NUMBERED_COUNT = 48;

// Video links: 41 YouTube links on imported rows. The 236 other links were taken out on 2026-12-31.
const TOTAL_VIDEO_LINKS = 41;

const COUNTED_TABLES = [
  'workouts', 'workout_exercises', 'assignments', 'assignment_exercises', 'set_logs', 'check_ins',
  'nutrition_plans', 'nutrition_meals', 'meal_items', 'meal_logs', 'meal_log_items',
];

const sorted = (values: string[]) => [...values].sort();
const starterOnly = (names: string[], starter: string[]) => names.filter((name) => starter.includes(name));
const importedFoodSources = (sources: string[]) => sources.filter((source) => source.startsWith('library-'));
const starterFoodSources = (sources: string[]) => sources.filter((source) => source.startsWith('seed-'));

async function exerciseId(name: string): Promise<string> {
  return (await superQuery<{ id: string }>(db, 'select id from public.exercises where account_id is null and name = $1', [name]))[0].id;
}

async function foodId(sourceId: string): Promise<string> {
  return (await superQuery<{ id: string }>(db, 'select id from public.foods where source_id = $1', [sourceId]))[0].id;
}

async function counts(): Promise<Record<string, number>> {
  const result: Record<string, number> = {};
  for (const table of COUNTED_TABLES) {
    result[table] = (await superQuery<{ n: number }>(db, `select count(*)::int as n from public.${table}`))[0].n;
  }
  return result;
}

async function links(): Promise<LinkRow[]> {
  return superQuery<LinkRow>(
    db,
    `select 'workout' as kind, id::text as id, exercise_id::text as exercise_id from public.workout_exercises
     union all
     select 'assignment', id::text, exercise_id::text from public.assignment_exercises
     order by kind, id`,
  );
}

async function foodSources(): Promise<string[]> {
  return sorted((await superQuery<{ source_id: string }>(db, 'select source_id from public.foods')).map((r) => r.source_id));
}

async function globalExerciseNames(): Promise<string[]> {
  return sorted((await superQuery<{ name: string }>(db, 'select name from public.exercises where account_id is null')).map((r) => r.name));
}

// Everything the swap could change in the library and in the logged rows. Used to prove a second run changes nothing.
async function librarySnapshot() {
  return {
    foods: await superQuery(db, 'select * from public.foods order by id'),
    servings: await superQuery(db, 'select * from public.food_servings order by id'),
    exercises: await superQuery(db, 'select * from public.exercises order by id'),
    counts: await counts(),
    links: await links(),
  };
}

// A refused statement aborts the transaction, so each attempt sits in a savepoint. Returns the error, or null.
async function attempt(sql: string, params: unknown[] = []): Promise<string | null> {
  await db.exec('savepoint attempt');
  try {
    await db.query(sql, params);
    await db.exec('release savepoint attempt');
    return null;
  } catch (error) {
    await db.exec('rollback to savepoint attempt');
    await db.exec('release savepoint attempt');
    return (error as Error).message;
  }
}

// Runs checks in a transaction that is always rolled back, so the rows they add never reach other tests.
async function rolledBack(checks: () => Promise<void>): Promise<void> {
  await asSuperuser(db);
  await db.exec('begin');
  try {
    await checks();
  } finally {
    await db.exec('rollback');
  }
}

beforeAll(async () => {
  // The library before the swap: 47 starter foods, 30 starter exercises, 20 household servings.
  db = await createDatabase();
  swapSql = readFileSync(path.join(MIGRATIONS_DIR, LIBRARY_SWAP), 'utf8');
  const f = await seed(db);

  // Meal plan with chicken (meal_items), then a logged day with rice (meal_log_items).
  const plan = await run(
    db,
    U.coachA,
    'select public.assign_nutrition_plan($1::uuid, $2::int, $3::numeric, $4::numeric, $5::numeric, $6::jsonb) as id',
    [CLIENT.c1, 2000, 150, 200, 60, JSON.stringify([{ name: 'Lunch', items: [{ food_id: await foodId('seed-chicken-breast'), grams: 150 }] }])],
  );
  if (plan.error) throw new Error(`assign_nutrition_plan failed: ${plan.error}`);
  const consent = await run(db, U.client1, 'select public.accept_consent($1) as id', ['draft-test-1']);
  if (consent.error) throw new Error(`accept_consent failed: ${consent.error}`);
  const log = await run(
    db,
    U.client1,
    'select public.log_meal($1::date, $2::jsonb) as id',
    ['2026-11-10', JSON.stringify([{ food_id: await foodId('seed-rice-white'), grams: 100 }])],
  );
  if (log.error) throw new Error(`log_meal failed: ${log.error}`);

  // A workout that uses Barbell curl (workout_exercises only).
  const arms = await run(
    db,
    U.coachA,
    'select public.save_workout($1, null, $2, null, $3::jsonb) as save_workout',
    [ACCOUNT.a, 'Arms', JSON.stringify([{ exercise_id: await exerciseId('Barbell curl'), sets: 3, reps: '10', rest_seconds: 60 }])],
  );
  if (arms.error) throw new Error(`save_workout failed: ${arms.error}`);

  // A workout that uses Dead bug. The hosted run has this row, so the swap must keep it.
  const core = await run(
    db,
    U.coachA,
    'select public.save_workout($1, null, $2, null, $3::jsonb) as save_workout',
    [ACCOUNT.a, 'Core day', JSON.stringify([{ exercise_id: await exerciseId('Dead bug'), sets: 2, reps: '8', rest_seconds: 60 }])],
  );
  if (core.error) throw new Error(`save_workout failed: ${core.error}`);

  // An assignment row that uses Hammer curl (assignment_exercises only). Written as the superuser.
  await superQuery(
    db,
    `insert into public.assignment_exercises
       (account_id, client_id, assignment_id, position, exercise_id, exercise_name, muscle_group, equipment, cue, sets, reps, rest_seconds)
     values ($1, $2, $3, 2, $4, 'Hammer curl', 'Arms', 'Dumbbells', 'Thumbs up.', 3, '10', 60)`,
    [ACCOUNT.a, CLIENT.c1, f.assignmentDelete, await exerciseId('Hammer curl')],
  );

  countsBefore = await counts();
  linksBefore = await links();
});

afterAll(async () => {
  await db?.close();
});

describe('before the swap', () => {
  it('the library is the starter library: 47 foods, 30 starter exercises, 20 servings', async () => {
    expect((await superQuery(db, 'select id from public.foods')).length).toBe(47);
    expect((await globalExerciseNames()).length).toBe(30);
    expect((await superQuery(db, 'select id from public.food_servings')).length).toBe(20);
  });

  it('the fixture has workouts, assignments, a meal plan and a meal log', () => {
    expect(countsBefore.workouts).toBe(4);
    expect(countsBefore.workout_exercises).toBe(5);
    expect(countsBefore.assignment_exercises).toBe(8);
    expect(countsBefore.meal_items).toBe(1);
    expect(countsBefore.meal_log_items).toBe(1);
  });
});

describe('the swap runs', () => {
  it('runs on the fixture database without errors', async () => {
    await asSuperuser(db);
    await db.exec(swapSql);
  });
});

describe('deletes keep the starter rows that are in use', () => {
  it('keeps the foods a meal plan item and a meal log item use', async () => {
    const sources = await foodSources();
    expect(sources).toContain('seed-chicken-breast');
    expect(sources).toContain('seed-rice-white');
  });

  it('keeps the exercises a workout row or an assignment row uses, including Dead bug', async () => {
    const names = await globalExerciseNames();
    expect(names).toContain('Barbell bench press');
    expect(names).toContain('Barbell curl');
    expect(names).toContain('Dead bug');
    expect(names).toContain('Hammer curl');
  });
});

describe('deletes keep the starter rows whose names clash with an imported row', () => {
  it('keeps the four clashing foods, used or not', async () => {
    const sources = await foodSources();
    for (const source of CLASH_FOODS) expect(sources, source).toContain(source);
  });

  it('keeps the nine clashing exercises, used or not (Back squat and Plank are unused)', async () => {
    const names = await globalExerciseNames();
    for (const name of CLASH_EXERCISES) expect(names, name).toContain(name);
  });
});

describe('deletes remove the starter rows nothing uses', () => {
  it('removes unused starter foods, and their household servings with them', async () => {
    const sources = await foodSources();
    expect(sources).not.toContain('seed-banana');
    expect(sources).not.toContain('seed-egg');
    expect(sorted(starterFoodSources(sources))).toEqual(sorted(KEPT_FOOD_SOURCES));

    const servings = await superQuery<{ source_id: string }>(
      db,
      'select f.source_id from public.food_servings s join public.foods f on f.id = s.food_id',
    );
    expect(sorted(servings.map((r) => r.source_id))).toEqual(sorted(['seed-almonds', 'seed-chicken-breast', 'seed-olive-oil', 'seed-rice-white']));
  });

  it('removes unused starter exercises and keeps only the clashing and in-use names', async () => {
    const names = await globalExerciseNames();
    expect(names).not.toContain('Push-up');
    expect(names).not.toContain('Cable crunch');
    expect(sorted(starterOnly(names, STARTER_EXERCISE_NAMES))).toEqual(sorted(KEPT_EXERCISE_NAMES));
  });

  it('leaves the coach-added exercises and the other account data alone', async () => {
    const own = await superQuery<{ name: string }>(db, 'select name from public.exercises where account_id is not null order by name');
    expect(own.map((r) => r.name)).toEqual(['Cable curl', 'Sled push']);
  });
});

describe('logged workout, assignment and meal rows keep their counts and their links', () => {
  it('every counted table has the same number of rows as before the swap', async () => {
    expect(await counts()).toEqual(countsBefore);
  });

  it('every workout row and assignment row still points at the same exercise', async () => {
    expect(await links()).toEqual(linksBefore);
  });
});

describe('the imported rows are inserted as the migration describes', () => {
  it('inserts 837 foods and 460 exercises (412 rows plus 48 numbered duplicates), on top of the kept starter rows', async () => {
    expect(importedFoodSources(await foodSources())).toHaveLength(IMPORTED_FOOD_COUNT);
    expect(await globalExerciseNames()).toHaveLength(KEPT_EXERCISE_NAMES.length + IMPORTED_EXERCISE_COUNT);
  });

  it('no imported food or exercise repeats a starter name, ignoring case', async () => {
    const importedExercises = (await globalExerciseNames()).filter((name) => !STARTER_EXERCISE_NAMES.includes(name));
    const starterLower = new Set(STARTER_EXERCISE_NAMES.map((name) => name.toLowerCase()));
    expect(importedExercises.filter((name) => starterLower.has(name.toLowerCase()))).toEqual([]);

    const clashFoods = await superQuery<{ n: number }>(
      db,
      `select count(*)::int as n from public.foods where source_id like 'library-%' and lower(name) = any($1::text[])`,
      [CLASH_FOOD_NAMES],
    );
    expect(clashFoods[0].n).toBe(0);
  });

  it('stores a food name over 200 characters, and the 717-character Vacuum Hypopressive cue', async () => {
    const longest = await superQuery<{ n: number }>(db, 'select max(char_length(name))::int as n from public.foods');
    expect(longest[0].n).toBeGreaterThan(200);
    expect(longest[0].n).toBeLessThanOrEqual(500);

    const cue = await superQuery<{ n: number }>(db, `select char_length(cue)::int as n from public.exercises where name = 'Vacuum Hypopressive'`);
    expect(cue).toEqual([{ n: 717 }]);
  });

  it('keeps foods with no fiber value as NULL, not 0', async () => {
    const nulls = await superQuery<{ n: number }>(db, `select count(*)::int as n from public.foods where source_id like 'library-%' and fiber_g is null`);
    expect(nulls[0].n).toBeGreaterThan(0);
    const zeros = await superQuery<{ n: number }>(db, `select count(*)::int as n from public.foods where source_id like 'library-%' and fiber_g = 0`);
    expect(zeros[0].n).toBeLessThan(importedFoodSources(await foodSources()).length);
  });

  it('keeps each video link with its provider: a URL and a provider both or neither', async () => {
    const mismatched = await superQuery<{ n: number }>(
      db,
      'select count(*)::int as n from public.exercises where (video_url is null) <> (video_provider is null)',
    );
    expect(mismatched[0].n).toBe(0);
  });

  it('only the 41 YouTube links end up in the library, and no other video host', async () => {
    const total = await superQuery<{ n: number }>(
      db,
      'select count(*)::int as n from public.exercises where video_provider is not null',
    );
    expect(total[0].n).toBe(TOTAL_VIDEO_LINKS);

    const providers = await superQuery<{ video_provider: string; n: number }>(
      db,
      'select video_provider, count(*)::int as n from public.exercises where video_provider is not null group by video_provider order by video_provider',
    );
    expect(providers).toEqual([
      { video_provider: 'youtube', n: 41 },
    ]);
  });

  it('the 48 numbered duplicates are in the library', async () => {
    const numbered = await superQuery<{ n: number }>(
      db,
      `select count(*)::int as n from public.exercises where account_id is null and name ~ ' \\([0-9]+\\)$'`,
    );
    expect(numbered).toEqual([{ n: IMPORTED_NUMBERED_COUNT }]);
  });

  it('every exercise name is unique, ignoring case', async () => {
    const dupes = await superQuery<{ name: string }>(
      db,
      'select lower(name) as name from public.exercises group by lower(name) having count(*) > 1',
    );
    expect(dupes).toEqual([]);
  });

  it('no starter row gets a video from the file', async () => {
    const starterWithVideo = await superQuery<{ name: string }>(
      db,
      `select name from public.exercises
       where account_id is null and (video_provider is not null or video_url is not null) and name = any($1::text[])`,
      [STARTER_EXERCISE_NAMES],
    );
    expect(starterWithVideo).toEqual([]);
  });
});

describe('schema changes', () => {
  it('foods.name takes 500 characters and refuses 501', async () => {
    await rolledBack(async () => {
      const ok = await attempt(
        'insert into public.foods (source_id, name, kcal, protein_g, carbs_g, fat_g, fiber_g) values ($1, $2, 1, 0, 0, 0, null)',
        ['test-name-500', 'a'.repeat(500)],
      );
      expect(ok).toBeNull();
      const tooLong = await attempt(
        'insert into public.foods (source_id, name, kcal, protein_g, carbs_g, fat_g, fiber_g) values ($1, $2, 1, 0, 0, 0, null)',
        ['test-name-501', 'a'.repeat(501)],
      );
      expect(tooLong).toContain('foods_name_check');
    });
  });

  it('foods.fiber_g takes NULL and still refuses a negative value', async () => {
    await rolledBack(async () => {
      const nullFiber = await attempt(
        'insert into public.foods (source_id, name, kcal, protein_g, carbs_g, fat_g, fiber_g) values ($1, $2, 1, 0, 0, 0, null)',
        ['test-fiber-null', 'Fiber unknown'],
      );
      expect(nullFiber).toBeNull();
      const negative = await attempt(
        'insert into public.foods (source_id, name, kcal, protein_g, carbs_g, fat_g, fiber_g) values ($1, $2, 1, 0, 0, 0, -1)',
        ['test-fiber-negative', 'Fiber negative'],
      );
      expect(negative).toContain('foods_fiber_g_check');
    });
  });

  it('exercises.cue takes 1000 characters and refuses 1001', async () => {
    await rolledBack(async () => {
      const ok = await attempt(
        'insert into public.exercises (account_id, name, muscle_group, cue) values ($1, $2, $3, $4)',
        [ACCOUNT.a, 'Cue at the limit', 'Core', 'a'.repeat(1000)],
      );
      expect(ok).toBeNull();
      const tooLong = await attempt(
        'insert into public.exercises (account_id, name, muscle_group, cue) values ($1, $2, $3, $4)',
        [ACCOUNT.a, 'Cue over the limit', 'Core', 'a'.repeat(1001)],
      );
      expect(tooLong).toContain('exercises_cue_check');
    });
  });

  it('exercises take a video_url and a video_provider of youtube, bunny, other or null, and refuse anything else', async () => {
    await rolledBack(async () => {
      const link = 'https://example.test/video/1';
      expect(await attempt(
        'insert into public.exercises (account_id, name, muscle_group, video_url, video_provider) values ($1, $2, $3, $4, $5)',
        [ACCOUNT.a, 'Video youtube', 'Core', link, 'youtube'],
      )).toBeNull();
      expect(await attempt(
        'insert into public.exercises (account_id, name, muscle_group, video_url, video_provider) values ($1, $2, $3, $4, $5)',
        [ACCOUNT.a, 'Video bunny', 'Core', link, 'bunny'],
      )).toBeNull();
      expect(await attempt(
        'insert into public.exercises (account_id, name, muscle_group, video_url, video_provider) values ($1, $2, $3, $4, $5)',
        [ACCOUNT.a, 'Video other', 'Core', link, 'other'],
      )).toBeNull();
      expect(await attempt(
        'insert into public.exercises (account_id, name, muscle_group) values ($1, $2, $3)',
        [ACCOUNT.a, 'Video none', 'Core'],
      )).toBeNull();
      expect(await attempt(
        'insert into public.exercises (account_id, name, muscle_group, video_url, video_provider) values ($1, $2, $3, $4, $5)',
        [ACCOUNT.a, 'Video vimeo', 'Core', link, 'vimeo'],
      )).toContain('exercises_video_provider_check');

      const stored = await superQuery<{ video_url: string | null; video_provider: string | null }>(
        db,
        `select video_url, video_provider from public.exercises where name = 'Video youtube'`,
      );
      expect(stored).toEqual([{ video_url: link, video_provider: 'youtube' }]);
    });
  });
});

describe('the swap is one transaction', () => {
  it('the file opens one transaction with begin; and commits it at the end', () => {
    const begins = swapSql.match(/^begin;\s*$/gm) ?? [];
    const commits = swapSql.match(/^commit;\s*$/gm) ?? [];
    expect(begins).toHaveLength(1);
    expect(commits).toHaveLength(1);
    expect(swapSql.indexOf('begin;')).toBeLessThan(swapSql.indexOf('commit;'));
    expect(swapSql.trimEnd().endsWith('commit;')).toBe(true);
  });

  it('a failure part way through leaves nothing applied: no new columns, no deletes', async () => {
    // A separate database, before the swap. The file runs with a failing statement just before its final commit.
    const other = await createDatabase();
    try {
      const broken = swapSql.replace(/^commit;\s*$/m, 'select 1/0;\ncommit;');
      expect(broken).not.toBe(swapSql);
      await expect(other.exec(broken)).rejects.toThrow();
      await other.exec('rollback');

      const videoColumn = await other.query<{ column_name: string }>(
        `select column_name from information_schema.columns
         where table_schema = 'public' and table_name = 'exercises' and column_name = 'video_provider'`,
      );
      expect(videoColumn.rows).toEqual([]);

      const fiber = await other.query<{ is_nullable: string }>(
        `select is_nullable from information_schema.columns
         where table_schema = 'public' and table_name = 'foods' and column_name = 'fiber_g'`,
      );
      expect(fiber.rows).toEqual([{ is_nullable: 'NO' }]);

      const starterFoods = await other.query<{ n: number }>('select count(*)::int as n from public.foods');
      expect(starterFoods.rows).toEqual([{ n: 47 }]);
      const starterExercises = await other.query<{ n: number }>('select count(*)::int as n from public.exercises where account_id is null');
      expect(starterExercises.rows).toEqual([{ n: 30 }]);
    } finally {
      await other.close();
    }
  });
});

describe('running the swap a second time changes nothing', () => {
  it('a link the coach added to a starter row is still there after a second run', async () => {
    await asSuperuser(db);
    await db.exec(`update public.exercises set video_url = 'https://example.test/own-link' where account_id is null and name = 'Lat pulldown'`);
    await db.exec(swapSql);
    const row = await superQuery<{ video_url: string | null }>(
      db,
      `select video_url from public.exercises where account_id is null and name = 'Lat pulldown'`,
    );
    expect(row).toEqual([{ video_url: 'https://example.test/own-link' }]);
  });

  it('a second run raises no error and leaves the library, the counts and the links as they were', async () => {
    const first = await librarySnapshot();
    await asSuperuser(db);
    await db.exec(swapSql);
    expect(await librarySnapshot()).toEqual(first);
  });
});

describe('signed-in users still read foods and exercises; anon reads none', () => {
  it('a signed-in client reads the kept starter foods and every imported food', async () => {
    const foods = await run<{ source_id: string }>(db, U.client1, 'select source_id from public.foods');
    expect(foods.error).toBeNull();
    const sources = foods.rows.map((r) => r.source_id);
    expect(sorted(starterFoodSources(sources))).toEqual(sorted(KEPT_FOOD_SOURCES));
    expect(importedFoodSources(sources)).toHaveLength(IMPORTED_FOOD_COUNT);
  });

  it('a signed-in client reads the kept starter exercises and every imported exercise', async () => {
    const exercises = await run<{ name: string }>(db, U.client1, 'select name from public.exercises where account_id is null');
    expect(exercises.error).toBeNull();
    const names = exercises.rows.map((r) => r.name);
    expect(sorted(starterOnly(names, STARTER_EXERCISE_NAMES))).toEqual(sorted(KEPT_EXERCISE_NAMES));
    expect(names).toHaveLength(KEPT_EXERCISE_NAMES.length + IMPORTED_EXERCISE_COUNT);
  });

  it('anon reads no foods and no exercises', async () => {
    const foods = await run(db, null, 'select id from public.foods');
    expect(foods.error).toBeNull();
    expect(foods.rows).toHaveLength(0);
    const exercises = await run(db, null, 'select id from public.exercises');
    expect(exercises.error).toBeNull();
    expect(exercises.rows).toHaveLength(0);
  });
});
