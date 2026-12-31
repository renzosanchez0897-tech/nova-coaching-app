import { targetForDate, targetSummary, type NutritionTargetRow } from './nutrition-targets';

// Read-only history that came in through an import. The pages read the rows; these helpers order, group and word them.

// The plain-words empty state for each imported section.
export const EMPTY_STATES = {
  weight: 'No weight measurements imported yet.',
  checkIns: 'No check-ins imported yet.',
  intake: 'No intake imported yet.',
  programs: 'No programs imported yet.',
  mealPlans: 'No meal plans imported yet.',
  workouts: 'No workouts imported yet.',
} as const;

// The date of birth as shown: the date when there is one, a request when the import flagged it as missing.
export function dateOfBirthLabel(profile: { birth_date: string | null; needs_dob: boolean }): string {
  if (profile.birth_date) return profile.birth_date;
  return profile.needs_dob ? 'DOB needed' : 'Not recorded';
}

// Check-ins and intakes ----------------------------------------------------------------------------------------------

export type SubmissionKind = 'check_in' | 'intake';

export type SubmissionRow = {
  id: string;
  kind: SubmissionKind;
  form_title: string;
  submitted_on: string;
  submitted_at: string | null;
  timeline_visible: boolean;
};

// Newest first: by the day submitted, then by the time. On the same day, a row with no time sorts after one with a time.
export function orderNewestFirst<T extends Pick<SubmissionRow, 'submitted_on' | 'submitted_at'>>(rows: T[]): T[] {
  return rows.slice().sort((a, b) => {
    if (a.submitted_on !== b.submitted_on) return a.submitted_on < b.submitted_on ? 1 : -1;
    if (a.submitted_at === b.submitted_at) return 0;
    if (a.submitted_at === null) return 1;
    if (b.submitted_at === null) return -1;
    return Date.parse(a.submitted_at) < Date.parse(b.submitted_at) ? 1 : -1;
  });
}

// The check-ins and the intakes, each newest first. An intake never appears in the check-in list, and the reverse.
export function splitSubmissions<T extends SubmissionRow>(rows: T[]): { checkIns: T[]; intakes: T[] } {
  return {
    checkIns: orderNewestFirst(rows.filter((row) => row.kind === 'check_in')),
    intakes: orderNewestFirst(rows.filter((row) => row.kind === 'intake')),
  };
}

export type AnswerRow = {
  submission_id: string;
  position: number;
  question_text: string;
  answer_text: string | null;
  answer_number: number | string | null;
  answer_json: unknown;
};

// The answers of each submission, in question order.
export function answersBySubmission(rows: AnswerRow[]): Map<string, AnswerRow[]> {
  const grouped = new Map<string, AnswerRow[]>();
  for (const row of rows) {
    const list = grouped.get(row.submission_id) ?? [];
    list.push(row);
    grouped.set(row.submission_id, list);
  }
  for (const list of grouped.values()) list.sort((a, b) => a.position - b.position);
  return grouped;
}

// The answer as words. Written text first, then the number, then a JSON value. Nothing at all reads as No answer.
export function answerText(answer: Pick<AnswerRow, 'answer_text' | 'answer_number' | 'answer_json'>): string {
  const text = answer.answer_text?.trim();
  if (text) return text;

  const number = answer.answer_number === null ? NaN : Number(answer.answer_number);
  if (Number.isFinite(number)) return String(number);

  const json = answer.answer_json;
  if (typeof json === 'string' && json.trim() !== '') return json.trim();
  if (typeof json === 'boolean') return json ? 'Yes' : 'No';
  if (typeof json === 'number' && Number.isFinite(json)) return String(json);
  if (Array.isArray(json)) {
    const parts = json
      .filter((item): item is string | number => typeof item === 'string' || typeof item === 'number')
      .map((item) => String(item).trim())
      .filter((item) => item !== '');
    if (parts.length > 0) return parts.join(', ');
  }
  return 'No answer';
}

// Workout history ----------------------------------------------------------------------------------------------------

export type WorkoutLogRow = {
  performed_on: string;
  exercise_name: string;
  set_number: number;
  reps_done: number | null;
  weight: number | string | null;
  weight_unit: string | null;
};

export type WorkoutSet = { setNumber: number; reps: number | null; weight: number | null; weightUnit: string | null };
export type WorkoutExercise = { name: string; sets: WorkoutSet[] };
export type WorkoutDay = { date: string; exercises: WorkoutExercise[] };

// One group per day, newest day first. Within a day, exercises sort by name and sets by set number.
export function groupWorkoutLogsByDate(rows: WorkoutLogRow[]): WorkoutDay[] {
  const byDate = new Map<string, Map<string, WorkoutSet[]>>();
  for (const row of rows) {
    let exercises = byDate.get(row.performed_on);
    if (exercises === undefined) {
      exercises = new Map<string, WorkoutSet[]>();
      byDate.set(row.performed_on, exercises);
    }
    const sets = exercises.get(row.exercise_name) ?? [];
    sets.push({
      setNumber: row.set_number,
      reps: row.reps_done,
      weight: row.weight === null ? null : Number(row.weight),
      weightUnit: row.weight_unit,
    });
    exercises.set(row.exercise_name, sets);
  }

  const days: WorkoutDay[] = [];
  for (const [date, exercises] of byDate) {
    const exerciseList = [...exercises.entries()]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([name, sets]) => ({ name, sets: sets.slice().sort((a, b) => a.setNumber - b.setNumber) }));
    days.push({ date, exercises: exerciseList });
  }
  return days.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

// One set as a line: "Set 2: 8 reps at 50 kg". A missing rep count or weight is said plainly.
export function setLine(set: WorkoutSet): string {
  const reps = set.reps === null ? 'reps not logged' : `${set.reps} reps`;
  const weight = set.weight === null || set.weightUnit === null ? '' : ` at ${set.weight} ${set.weightUnit}`;
  return `Set ${set.setNumber}: ${reps}${weight}`;
}

// Programs -----------------------------------------------------------------------------------------------------------

export type ProgramRow = {
  id: string;
  name: string;
  starts_on: string;
  ends_on: string | null;
  description: string | null;
};
export type ProgramWeekRow = { id: string; program_id: string; week_number: number };
export type ProgramDayRow = {
  id: string;
  program_id: string;
  week_id: string;
  day_number: number;
  title: string | null;
  notes: string | null;
};
export type ProgramExerciseRow = {
  day_id: string;
  position: number;
  exercise_name: string;
  sets: number;
  reps: string | null;
  rest_seconds: number | null;
  notes: string | null;
};

export type ProgramHistory = ProgramRow & {
  weeks: {
    id: string;
    week_number: number;
    days: (Omit<ProgramDayRow, 'program_id' | 'week_id'> & { exercises: ProgramExerciseRow[] })[];
  }[];
};

// One exercise as a line: "Squat: 3 sets, 8-10 reps, rest 90 s". Missing reps or rest are said plainly.
export function programExerciseLine(exercise: ProgramExerciseRow): string {
  const reps = exercise.reps === null ? 'reps not set' : `${exercise.reps} reps`;
  const rest = exercise.rest_seconds === null ? 'rest not set' : `rest ${exercise.rest_seconds} s`;
  return `${exercise.exercise_name}: ${exercise.sets} sets, ${reps}, ${rest}`;
}

// Programs newest first. Weeks by week number, days by day number, exercises by position.
export function buildProgramHistory(
  programs: ProgramRow[],
  weeks: ProgramWeekRow[],
  days: ProgramDayRow[],
  exercises: ProgramExerciseRow[],
): ProgramHistory[] {
  return programs
    .slice()
    .sort((a, b) => (a.starts_on < b.starts_on ? 1 : a.starts_on > b.starts_on ? -1 : 0))
    .map((program) => ({
      ...program,
      weeks: weeks
        .filter((week) => week.program_id === program.id)
        .sort((a, b) => a.week_number - b.week_number)
        .map((week) => ({
          id: week.id,
          week_number: week.week_number,
          days: days
            .filter((day) => day.week_id === week.id)
            .sort((a, b) => a.day_number - b.day_number)
            .map((day) => ({
              id: day.id,
              day_number: day.day_number,
              title: day.title,
              notes: day.notes,
              exercises: exercises.filter((item) => item.day_id === day.id).sort((a, b) => a.position - b.position),
            })),
        })),
    }));
}

// Meal plans ---------------------------------------------------------------------------------------------------------

export type DayType = 'training' | 'rest';

export type MealPlanRow = {
  id: string;
  name: string;
  starts_on: string;
  ends_on: string | null;
  day_type: DayType | null;
  notes: string | null;
};
export type MealRow = { id: string; plan_id: string; position: number; name: string; notes: string | null };
// An item is grams, or a count in pieces or servings. A row has one of the two.
export type MealItemRow = {
  meal_id: string;
  plan_id: string;
  position: number;
  food_name: string;
  grams: number | string | null;
  count_unit: string | null;
  count: number | string | null;
};

export type MealItem = { foodName: string; grams: number | null; countUnit: string | null; count: number | null };

export type MealPlanHistory = MealPlanRow & {
  // The calorie and macro target in force on the plan's start date. Null when none had started by then.
  target: NutritionTargetRow | null;
  meals: { id: string; name: string; notes: string | null; items: MealItem[] }[];
};

// Meal plans newest first. Each plan carries the target in force on its start date, its meals in order and the foods in
// each meal in order.
export function buildMealPlanHistory(
  plans: MealPlanRow[],
  meals: MealRow[],
  items: MealItemRow[],
  targets: NutritionTargetRow[],
): MealPlanHistory[] {
  return plans
    .slice()
    .sort((a, b) => (a.starts_on < b.starts_on ? 1 : a.starts_on > b.starts_on ? -1 : 0))
    .map((plan) => ({
      ...plan,
      target: targetForDate(targets, plan.starts_on),
      meals: meals
        .filter((meal) => meal.plan_id === plan.id)
        .sort((a, b) => a.position - b.position)
        .map((meal) => ({
          id: meal.id,
          name: meal.name,
          notes: meal.notes,
          items: items
            .filter((item) => item.meal_id === meal.id)
            .sort((a, b) => a.position - b.position)
            .map((item) => ({
              foodName: item.food_name,
              grams: item.grams === null ? null : Number(item.grams),
              countUnit: item.count_unit,
              count: item.count === null ? null : Number(item.count),
            })),
        })),
    }));
}

// The words for a meal plan's target, or for the lack of one.
export function mealPlanTargetLine(target: NutritionTargetRow | null): string {
  return target === null ? 'No calorie target on this date.' : `Target: ${targetSummary(target)}`;
}

export function dayTypeLabel(dayType: DayType | null): string {
  if (dayType === 'training') return 'Training day';
  if (dayType === 'rest') return 'Rest day';
  return 'Day type not set';
}

// One food as a line: "100 g Oats", "2 pieces Egg" or "1 serving Oats". Grams win when both are set.
export function mealItemLine(item: MealItem): string {
  if (item.grams !== null) return `${item.grams} g ${item.foodName}`;
  if (item.countUnit !== null && item.count !== null) {
    const unit = item.count === 1 ? item.countUnit : `${item.countUnit}s`;
    return `${item.count} ${unit} ${item.foodName}`;
  }
  return item.foodName;
}
