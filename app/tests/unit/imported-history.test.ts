import { describe, expect, it } from 'vitest';
import {
  answersBySubmission,
  answerText,
  buildMealPlanHistory,
  buildProgramHistory,
  dateOfBirthLabel,
  dayTypeLabel,
  EMPTY_STATES,
  groupWorkoutLogsByDate,
  mealItemLine,
  mealPlanTargetLine,
  orderNewestFirst,
  programExerciseLine,
  setLine,
  splitSubmissions,
  type AnswerRow,
  type SubmissionRow,
} from '@/lib/imported-history';
import type { NutritionTargetRow } from '@/lib/nutrition-targets';

function submission(overrides: Partial<SubmissionRow> & Pick<SubmissionRow, 'id' | 'kind'>): SubmissionRow {
  return {
    form_title: 'Weekly check-in',
    submitted_on: '2026-03-01',
    submitted_at: null,
    timeline_visible: true,
    ...overrides,
  };
}

describe('dateOfBirthLabel', () => {
  it('shows the date when one is recorded', () => {
    expect(dateOfBirthLabel({ birth_date: '1990-01-01', needs_dob: false })).toBe('1990-01-01');
  });

  it('asks for the date when the import flagged it as missing', () => {
    expect(dateOfBirthLabel({ birth_date: null, needs_dob: true })).toBe('DOB needed');
  });

  it('says not recorded when there is no date and nothing was flagged', () => {
    expect(dateOfBirthLabel({ birth_date: null, needs_dob: false })).toBe('Not recorded');
  });
});

describe('orderNewestFirst', () => {
  it('puts the most recent day first', () => {
    const rows = [
      submission({ id: 'old', kind: 'check_in', submitted_on: '2026-02-01' }),
      submission({ id: 'new', kind: 'check_in', submitted_on: '2026-03-08' }),
    ];
    expect(orderNewestFirst(rows).map((row) => row.id)).toEqual(['new', 'old']);
  });

  it('breaks a tie on the same day by the time, latest first', () => {
    const rows = [
      submission({ id: 'morning', kind: 'check_in', submitted_on: '2026-03-08', submitted_at: '2026-03-08T08:00:00Z' }),
      submission({ id: 'evening', kind: 'check_in', submitted_on: '2026-03-08', submitted_at: '2026-03-08T20:00:00Z' }),
    ];
    expect(orderNewestFirst(rows).map((row) => row.id)).toEqual(['evening', 'morning']);
  });

  it('puts a row with no time after a row with a time on the same day', () => {
    const rows = [
      submission({ id: 'untimed', kind: 'check_in', submitted_on: '2026-03-08', submitted_at: null }),
      submission({ id: 'timed', kind: 'check_in', submitted_on: '2026-03-08', submitted_at: '2026-03-08T09:00:00Z' }),
    ];
    expect(orderNewestFirst(rows).map((row) => row.id)).toEqual(['timed', 'untimed']);
  });

  it('is empty for no rows', () => {
    expect(orderNewestFirst([])).toEqual([]);
  });
});

describe('splitSubmissions', () => {
  const rows = [
    submission({ id: 'c-old', kind: 'check_in', submitted_on: '2026-02-01' }),
    submission({ id: 'intake', kind: 'intake', form_title: 'Intake form', submitted_on: '2025-12-20' }),
    submission({ id: 'c-new', kind: 'check_in', submitted_on: '2026-03-08' }),
  ];

  it('keeps the intake out of the check-ins', () => {
    const { checkIns } = splitSubmissions(rows);
    expect(checkIns.map((row) => row.id)).toEqual(['c-new', 'c-old']);
    expect(checkIns.some((row) => row.kind === 'intake')).toBe(false);
  });

  it('keeps the check-ins out of the intake', () => {
    const { intakes } = splitSubmissions(rows);
    expect(intakes.map((row) => row.id)).toEqual(['intake']);
  });

  it('loses no rows', () => {
    const { checkIns, intakes } = splitSubmissions(rows);
    expect(checkIns.length + intakes.length).toBe(rows.length);
  });

  it('is empty on both sides when there are no submissions', () => {
    expect(splitSubmissions([])).toEqual({ checkIns: [], intakes: [] });
  });
});

describe('answersBySubmission and answerText', () => {
  const answer = (overrides: Partial<AnswerRow> & Pick<AnswerRow, 'submission_id' | 'position'>): AnswerRow => ({
    question_text: 'Question',
    answer_text: null,
    answer_number: null,
    answer_json: null,
    ...overrides,
  });

  it('groups answers by submission, each group in question order', () => {
    const grouped = answersBySubmission([
      answer({ submission_id: 's1', position: 2, question_text: 'Third' }),
      answer({ submission_id: 's2', position: 0, question_text: 'Other' }),
      answer({ submission_id: 's1', position: 0, question_text: 'First' }),
      answer({ submission_id: 's1', position: 1, question_text: 'Second' }),
    ]);
    expect(grouped.get('s1')?.map((row) => row.question_text)).toEqual(['First', 'Second', 'Third']);
    expect(grouped.get('s2')?.map((row) => row.question_text)).toEqual(['Other']);
    expect(grouped.has('s3')).toBe(false);
  });

  it('is empty for no answers', () => {
    expect(answersBySubmission([]).size).toBe(0);
  });

  it('shows written text first, trimmed', () => {
    expect(answerText({ answer_text: '  Slept well  ', answer_number: 4, answer_json: null })).toBe('Slept well');
  });

  it('shows the number when there is no text, including zero', () => {
    expect(answerText({ answer_text: null, answer_number: 4.5, answer_json: null })).toBe('4.5');
    expect(answerText({ answer_text: '', answer_number: 0, answer_json: null })).toBe('0');
    expect(answerText({ answer_text: null, answer_number: '3', answer_json: null })).toBe('3');
  });

  it('joins a list of values from a JSON answer', () => {
    expect(answerText({ answer_text: null, answer_number: null, answer_json: ['Oats', 'Eggs'] })).toBe('Oats, Eggs');
  });

  it('reads a JSON yes or no as words', () => {
    expect(answerText({ answer_text: null, answer_number: null, answer_json: true })).toBe('Yes');
    expect(answerText({ answer_text: null, answer_number: null, answer_json: false })).toBe('No');
  });

  it('says No answer when nothing was given', () => {
    expect(answerText({ answer_text: '   ', answer_number: null, answer_json: null })).toBe('No answer');
  });
});

describe('groupWorkoutLogsByDate and setLine', () => {
  const logs = [
    { performed_on: '2026-02-10', exercise_name: 'Back squat', set_number: 2, reps_done: 8, weight: 60, weight_unit: 'kg' },
    { performed_on: '2026-02-10', exercise_name: 'Back squat', set_number: 1, reps_done: 10, weight: 55, weight_unit: 'kg' },
    { performed_on: '2026-02-10', exercise_name: 'Bench press', set_number: 1, reps_done: null, weight: null, weight_unit: null },
    { performed_on: '2026-02-03', exercise_name: 'Back squat', set_number: 1, reps_done: 5, weight: '40.0', weight_unit: 'lb' },
  ];

  it('groups by date, newest day first', () => {
    expect(groupWorkoutLogsByDate(logs).map((day) => day.date)).toEqual(['2026-02-10', '2026-02-03']);
  });

  it('groups the sets under their exercise, in set order, and exercises by name', () => {
    const [latest] = groupWorkoutLogsByDate(logs);
    expect(latest.exercises.map((exercise) => exercise.name)).toEqual(['Back squat', 'Bench press']);
    expect(latest.exercises[0].sets.map((set) => set.setNumber)).toEqual([1, 2]);
    expect(latest.exercises[0].sets[0]).toEqual({ setNumber: 1, reps: 10, weight: 55, weightUnit: 'kg' });
  });

  it('reads a numeric text weight as a number, with its own unit', () => {
    const earlier = groupWorkoutLogsByDate(logs)[1];
    expect(earlier.exercises[0].sets[0]).toEqual({ setNumber: 1, reps: 5, weight: 40, weightUnit: 'lb' });
  });

  it('is empty for no logs', () => {
    expect(groupWorkoutLogsByDate([])).toEqual([]);
  });

  it('words a set, and says plainly when reps or weight were not logged', () => {
    expect(setLine({ setNumber: 1, reps: 10, weight: 55, weightUnit: 'kg' })).toBe('Set 1: 10 reps at 55 kg');
    expect(setLine({ setNumber: 1, reps: null, weight: null, weightUnit: null })).toBe('Set 1: reps not logged');
  });
});

describe('buildProgramHistory and programExerciseLine', () => {
  const programs = [
    { id: 'p1', name: 'Starter block', starts_on: '2026-01-01', ends_on: '2026-01-28', description: 'Four weeks of basics.' },
    { id: 'p2', name: 'Build block', starts_on: '2026-03-01', ends_on: null, description: null },
  ];
  const weeks = [
    { id: 'w2', program_id: 'p1', week_number: 2 },
    { id: 'w1', program_id: 'p1', week_number: 1 },
    { id: 'w3', program_id: 'p2', week_number: 1 },
  ];
  const days = [
    { id: 'd2', program_id: 'p1', week_id: 'w1', day_number: 2, title: 'Pull', notes: null },
    { id: 'd1', program_id: 'p1', week_id: 'w1', day_number: 1, title: 'Push', notes: 'Warm up first' },
  ];
  const exercises = [
    { day_id: 'd1', position: 1, exercise_name: 'Bench press', sets: 3, reps: '8-10', rest_seconds: 90, notes: null },
    { day_id: 'd1', position: 0, exercise_name: 'Push-up', sets: 2, reps: null, rest_seconds: null, notes: 'Slow' },
  ];

  it('lists programs newest first, with weeks, days and exercises in order', () => {
    const history = buildProgramHistory(programs, weeks, days, exercises);
    expect(history.map((program) => program.id)).toEqual(['p2', 'p1']);

    const starter = history[1];
    expect(starter.weeks.map((week) => week.week_number)).toEqual([1, 2]);
    expect(starter.weeks[0].days.map((day) => day.day_number)).toEqual([1, 2]);
    expect(starter.weeks[0].days[0].exercises.map((exercise) => exercise.exercise_name)).toEqual(['Push-up', 'Bench press']);
    expect(starter.weeks[1].days).toEqual([]);
    expect(starter.description).toBe('Four weeks of basics.');
    expect(history[0].description).toBeNull();
  });

  it('gives a program with no weeks an empty list of weeks', () => {
    expect(buildProgramHistory(programs, [], [], [])[0].weeks).toEqual([]);
  });

  it('is empty for no programs', () => {
    expect(buildProgramHistory([], [], [], [])).toEqual([]);
  });

  it('words an exercise, and says plainly when reps or rest were not set', () => {
    expect(programExerciseLine(exercises[1])).toBe('Push-up: 2 sets, reps not set, rest not set');
    expect(programExerciseLine(exercises[0])).toBe('Bench press: 3 sets, 8-10 reps, rest 90 s');
  });
});

describe('buildMealPlanHistory, mealPlanTargetLine, dayTypeLabel and mealItemLine', () => {
  const targets: NutritionTargetRow[] = [
    { starts_on: '2026-01-01', kcal: 2000, protein_g: 150, carbs_g: 200, fat_g: 60 },
    { starts_on: '2026-03-01', kcal: 1800, protein_g: 160, carbs_g: 150, fat_g: 55 },
  ];
  const plans = [
    { id: 'm0', name: 'Early plan', starts_on: '2025-12-01', ends_on: null, day_type: null, notes: null },
    { id: 'm1', name: 'Lunch focus', starts_on: '2026-02-01', ends_on: null, day_type: 'training' as const, notes: 'Eat early.' },
    { id: 'm2', name: 'Rest day', starts_on: '2026-04-01', ends_on: null, day_type: 'rest' as const, notes: null },
  ];
  const meals = [
    { id: 'k2', plan_id: 'm1', position: 1, name: 'Dinner', notes: null },
    { id: 'k1', plan_id: 'm1', position: 0, name: 'Breakfast', notes: 'Same every day.' },
  ];
  const items = [
    { meal_id: 'k1', plan_id: 'm1', position: 1, food_name: 'Oats', grams: 60, count_unit: null, count: null },
    { meal_id: 'k1', plan_id: 'm1', position: 0, food_name: 'Milk', grams: '250.0', count_unit: null, count: null },
    { meal_id: 'k1', plan_id: 'm1', position: 2, food_name: 'Egg', grams: null, count_unit: 'piece', count: '2' },
  ];

  it('lists plans newest first, each with the target in force on its start date', () => {
    const history = buildMealPlanHistory(plans, meals, items, targets);
    expect(history.map((plan) => plan.id)).toEqual(['m2', 'm1', 'm0']);
    expect(history[0].target?.kcal).toBe(1800);
    expect(history[1].target?.kcal).toBe(2000);
    expect(history[2].target).toBeNull();
  });

  it('puts meals in order, and the foods in each meal in order, with grams and counts as numbers', () => {
    const lunchFocus = buildMealPlanHistory(plans, meals, items, targets)[1];
    expect(lunchFocus.meals.map((meal) => meal.name)).toEqual(['Breakfast', 'Dinner']);
    expect(lunchFocus.meals[0].notes).toBe('Same every day.');
    expect(lunchFocus.meals[0].items).toEqual([
      { foodName: 'Milk', grams: 250, countUnit: null, count: null },
      { foodName: 'Oats', grams: 60, countUnit: null, count: null },
      { foodName: 'Egg', grams: null, countUnit: 'piece', count: 2 },
    ]);
    expect(lunchFocus.meals[1].items).toEqual([]);
  });

  it('carries the plan day type and notes through', () => {
    const history = buildMealPlanHistory(plans, meals, items, targets);
    // Newest first: the rest-day plan, then the lunch focus plan, then the early plan.
    expect(history[0].day_type).toBe('rest');
    expect(history[1].day_type).toBe('training');
    expect(history[1].notes).toBe('Eat early.');
    expect(history[2].day_type).toBeNull();
  });

  it('is empty for no plans', () => {
    expect(buildMealPlanHistory([], [], [], [])).toEqual([]);
  });

  it('words the target, or says there is none on that date', () => {
    expect(mealPlanTargetLine(targets[0])).toBe('Target: 2000 kcal · protein 150 g · carbs 200 g · fat 60 g');
    expect(mealPlanTargetLine(null)).toBe('No calorie target on this date.');
  });

  it('words the day type, or says it is not set', () => {
    expect(dayTypeLabel('training')).toBe('Training day');
    expect(dayTypeLabel('rest')).toBe('Rest day');
    expect(dayTypeLabel(null)).toBe('Day type not set');
  });

  it('words a food by grams, or by a count in pieces or servings with the right plural', () => {
    expect(mealItemLine({ foodName: 'Oats', grams: 60, countUnit: null, count: null })).toBe('60 g Oats');
    expect(mealItemLine({ foodName: 'Egg', grams: null, countUnit: 'piece', count: 1 })).toBe('1 piece Egg');
    expect(mealItemLine({ foodName: 'Egg', grams: null, countUnit: 'piece', count: 2 })).toBe('2 pieces Egg');
    expect(mealItemLine({ foodName: 'Rice', grams: null, countUnit: 'serving', count: 1.5 })).toBe('1.5 servings Rice');
  });

  it('shows the food name alone when neither grams nor a count was set', () => {
    expect(mealItemLine({ foodName: 'Salt', grams: null, countUnit: null, count: null })).toBe('Salt');
  });
});

describe('empty states', () => {
  it('has a plain sentence for every imported section', () => {
    for (const message of Object.values(EMPTY_STATES)) {
      expect(message).toMatch(/^No .+ imported yet\.$/);
    }
  });

  it('covers every section that can come back empty', () => {
    expect(Object.keys(EMPTY_STATES).sort()).toEqual(
      ['checkIns', 'intake', 'mealPlans', 'programs', 'weight', 'workouts'].sort(),
    );
  });
});
