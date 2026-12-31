import type { SupabaseClient } from '@supabase/supabase-js';
import { weightSeries, type WeightMetricRow } from '@/lib/body-metrics';
import type { WeightUnit } from '@/lib/constants';
import { photoIdsBySubmission } from '@/lib/media/check-in-photos';
import {
  answersBySubmission,
  buildMealPlanHistory,
  buildProgramHistory,
  groupWorkoutLogsByDate,
  splitSubmissions,
  type AnswerRow,
  type MealItemRow,
  type MealPlanRow,
  type MealRow,
  type ProgramDayRow,
  type ProgramExerciseRow,
  type ProgramRow,
  type ProgramWeekRow,
  type SubmissionRow,
  type WorkoutLogRow,
} from '@/lib/imported-history';
import type { NutritionTargetRow } from '@/lib/nutrition-targets';
import { readSection } from '@/lib/section-read';

// The imported history of one client, read only. It is shared by the profile tabs, so each tab reads the same way.
// Each read stands on its own: a read that fails makes only the sections it feeds unavailable. The coach's row rules
// keep every query to this account.

export type ImportedProfileRow = {
  birth_date: string | null;
  needs_dob: boolean;
  start_date: string | null;
  goal: string | null;
  package: string | null;
  unit_pref: WeightUnit;
  timezone: string | null;
};

export type ImportedHistory = {
  profile: ImportedProfileRow | null;
  weight: { unit: WeightUnit; series: ReturnType<typeof weightSeries> } | null;
  checkIns: SubmissionRow[] | null;
  intakes: SubmissionRow[] | null;
  answers: Map<string, AnswerRow[]>;
  programs: ReturnType<typeof buildProgramHistory> | null;
  mealPlans: ReturnType<typeof buildMealPlanHistory> | null;
  workouts: ReturnType<typeof groupWorkoutLogsByDate> | null;
  checkInPhotos: Map<string, string[]> | null;
};

const skipped = { data: [], error: null };

export async function loadImportedHistory(supabase: SupabaseClient, id: string): Promise<ImportedHistory> {
  const [profileResult, metricsResult, submissionsResult, programsResult, mealPlansResult, targetsResult, workoutLogsResult] =
    await Promise.all([
      supabase.from('clients').select('birth_date, needs_dob, start_date, goal, package, unit_pref, timezone').eq('id', id),
      supabase.from('body_metrics').select('measured_on, canonical_value').eq('client_id', id).eq('metric', 'weight').order('measured_on'),
      supabase
        .from('imported_submissions')
        .select('id, kind, form_title, submitted_on, submitted_at, timeline_visible')
        .eq('client_id', id),
      supabase
        .from('programs')
        .select('id, name, starts_on, ends_on, description')
        .eq('client_id', id)
        .order('starts_on', { ascending: false }),
      supabase
        .from('meal_plans')
        .select('id, name, starts_on, ends_on, day_type, notes')
        .eq('client_id', id)
        .order('starts_on', { ascending: false }),
      supabase.from('nutrition_targets').select('starts_on, kcal, protein_g, carbs_g, fat_g').eq('client_id', id).order('starts_on'),
      supabase
        .from('workout_logs')
        .select('performed_on, exercise_name, set_number, reps_done, weight, weight_unit')
        .eq('client_id', id)
        .order('performed_on', { ascending: false })
        .order('exercise_name')
        .order('set_number'),
    ]);
  const profileRead = readSection<ImportedProfileRow>(profileResult);
  const metricsRead = readSection<WeightMetricRow>(metricsResult);
  const submissionsRead = readSection<SubmissionRow>(submissionsResult);
  const programsRead = readSection<ProgramRow>(programsResult);
  const mealPlansRead = readSection<MealPlanRow>(mealPlansResult);
  const targetsRead = readSection<NutritionTargetRow>(targetsResult);
  const workoutLogsRead = readSection<WorkoutLogRow>(workoutLogsResult);

  // A parent that failed has no rows, so its children are not read either.
  const submissions = submissionsRead.ok ? submissionsRead.rows : [];
  const programRows = programsRead.ok ? programsRead.rows : [];
  const mealPlanRows = mealPlansRead.ok ? mealPlansRead.rows : [];
  const submissionIds = submissions.map((row) => row.id);
  const programIds = programRows.map((row) => row.id);
  const planIds = mealPlanRows.map((row) => row.id);
  const [answersResult, weeksResult, daysResult, exercisesResult, mealsResult, mealItemsResult, mediaResult] = await Promise.all([
    submissionIds.length > 0
      ? supabase
          .from('imported_submission_answers')
          .select('submission_id, position, question_text, answer_text, answer_number, answer_json')
          .in('submission_id', submissionIds)
          .order('position')
      : skipped,
    programIds.length > 0 ? supabase.from('program_weeks').select('id, program_id, week_number').in('program_id', programIds) : skipped,
    programIds.length > 0
      ? supabase.from('program_days').select('id, program_id, week_id, day_number, title, notes').in('program_id', programIds)
      : skipped,
    programIds.length > 0
      ? supabase
          .from('program_day_exercises')
          .select('day_id, position, exercise_name, sets, reps, rest_seconds, notes')
          .in('program_id', programIds)
      : skipped,
    planIds.length > 0
      ? supabase.from('meal_plan_meals').select('id, plan_id, position, name, notes').in('plan_id', planIds)
      : skipped,
    planIds.length > 0
      ? supabase
          .from('meal_plan_items')
          .select('meal_id, plan_id, position, food_name, grams, count_unit, count')
          .in('plan_id', planIds)
      : skipped,
    submissionIds.length > 0
      ? supabase
          .from('check_in_media')
          .select('id, submission_id')
          .in('submission_id', submissionIds)
          .eq('kind', 'photo')
          .order('created_at')
      : skipped,
  ]);
  const answersRead = readSection<AnswerRow>(answersResult);
  const mediaRead = readSection<{ id: string; submission_id: string }>(mediaResult);
  const weeksRead = readSection<ProgramWeekRow>(weeksResult);
  const daysRead = readSection<ProgramDayRow>(daysResult);
  const exercisesRead = readSection<ProgramExerciseRow>(exercisesResult);
  const mealsRead = readSection<MealRow>(mealsResult);
  const mealItemsRead = readSection<MealItemRow>(mealItemsResult);

  // Each section is built only from the reads it needs. A null value is shown as the unavailable notice.
  const profile = profileRead.ok ? (profileRead.rows[0] ?? null) : null;
  // Weight is shown in the client's unit, so it needs the profile as well as the measurements.
  const weight = profile && metricsRead.ok ? { unit: profile.unit_pref, series: weightSeries(metricsRead.rows, profile.unit_pref) } : null;
  const answers = answersBySubmission(answersRead.ok ? answersRead.rows : []);
  const split = submissionsRead.ok && answersRead.ok ? splitSubmissions(submissionsRead.rows) : null;
  const checkInPhotos = submissionsRead.ok && mediaRead.ok ? photoIdsBySubmission(mediaRead.rows) : null;
  const programs =
    programsRead.ok && weeksRead.ok && daysRead.ok && exercisesRead.ok
      ? buildProgramHistory(programsRead.rows, weeksRead.rows, daysRead.rows, exercisesRead.rows)
      : null;
  const mealPlans =
    mealPlansRead.ok && mealsRead.ok && mealItemsRead.ok && targetsRead.ok
      ? buildMealPlanHistory(mealPlansRead.rows, mealsRead.rows, mealItemsRead.rows, targetsRead.rows)
      : null;
  const workouts = workoutLogsRead.ok ? groupWorkoutLogsByDate(workoutLogsRead.rows) : null;

  return {
    profile,
    weight,
    checkIns: split ? split.checkIns : null,
    intakes: split ? split.intakes : null,
    answers,
    programs,
    mealPlans,
    workouts,
    checkInPhotos,
  };
}
