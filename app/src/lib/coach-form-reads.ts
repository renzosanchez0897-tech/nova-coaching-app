import { coachNumberText } from '@/lib/check-in-wizard';
import { isWeightUnit, type WeightUnit } from '@/lib/constants';
import { describeAnswer, type QuestionType } from '@/lib/forms';
import type { createClient } from '@/lib/supabase/server';

type CoachSupabase = Awaited<ReturnType<typeof createClient>>;

// One answer, with the question it answers, for a coach to read the question and the answer apart.
export type SubmissionAnswer = { questionId: string; question: string; answer: string };

// A submission of a form, with its answers in the order of the form's questions: as question and answer pairs, and as
// "Label: value" lines for the short check-in summaries.
export type SubmissionLines = {
  id: string;
  clientId: string;
  forDate: string;
  submittedAt: string;
  reviewedAt: string | null;
  lines: string[];
  answers: SubmissionAnswer[];
  // The photos and videos the client sent with the answers, with their spots. A coach opens each one from its path.
  media: { path: string; slot: string; kind: 'photo' | 'video' }[];
};

type SubmissionRow = {
  id: string;
  client_id: string;
  form_id: string;
  for_date: string;
  submitted_at: string;
  reviewed_at: string | null;
};

// The submissions of every form of one type (check_in or daily_habits), newest first. Row-level security limits the
// rows to the coach's own account.
export async function loadSubmissionLines(
  supabase: CoachSupabase,
  formType: 'check_in' | 'daily_habits',
  options: { limit: number; clientId?: string; fromDate?: string },
): Promise<SubmissionLines[]> {
  const { data: forms, error: formError } = await supabase.from('forms').select('id').eq('type', formType);
  if (formError) throw formError;
  return linesForForms(supabase, (forms ?? []).map((form) => form.id as string), options);
}

// The submissions of one form (any type), newest first, for the coach's form page.
export async function loadFormSubmissionLines(
  supabase: CoachSupabase,
  formId: string,
  options: { limit: number; clientId?: string },
): Promise<SubmissionLines[]> {
  return linesForForms(supabase, [formId], options);
}

async function linesForForms(
  supabase: CoachSupabase,
  formIds: string[],
  options: { limit: number; clientId?: string; fromDate?: string },
): Promise<SubmissionLines[]> {
  if (formIds.length === 0) return [];

  let query = supabase
    .from('form_submissions')
    .select('id, client_id, form_id, for_date, submitted_at, reviewed_at')
    .in('form_id', formIds)
    .order('for_date', { ascending: false })
    .limit(options.limit);
  if (options.clientId) query = query.eq('client_id', options.clientId);
  if (options.fromDate) query = query.gte('for_date', options.fromDate);
  const { data: submissionRows, error: submissionError } = await query;
  if (submissionError) throw submissionError;
  const submissions = (submissionRows ?? []) as SubmissionRow[];
  if (submissions.length === 0) return [];

  const [questionsResult, answersResult, accountResult] = await Promise.all([
    supabase.from('form_questions').select('id, position, type, unit, max_value, config').in('form_id', formIds),
    supabase
      .from('form_answers')
      .select('submission_id, question_id, question_label, value_number, value_text, value_json')
      .in('submission_id', submissions.map((row) => row.id)),
    supabase.from('accounts').select('weight_unit').limit(1).maybeSingle(),
  ]);
  if (questionsResult.error) throw questionsResult.error;
  if (answersResult.error) throw answersResult.error;
  const accountUnit = (accountResult.data as { weight_unit: string } | null)?.weight_unit ?? '';
  const weightUnit: WeightUnit = isWeightUnit(accountUnit) ? accountUnit : 'lb';
  const numberQuestion = new Map(
    (questionsResult.data ?? []).map((row) => {
      const config = (row.config as Record<string, unknown> | null) ?? {};
      return [
        row.id as string,
        {
          type: row.type as string,
          unit: (row.unit as string | null) ?? null,
          max: row.max_value === null ? null : Number(row.max_value),
          key: typeof config.key === 'string' ? config.key : null,
        },
      ];
    }),
  );

  const position = new Map((questionsResult.data ?? []).map((row) => [row.id as string, row.position as number]));
  const typeOf = new Map((questionsResult.data ?? []).map((row) => [row.id as string, row.type as QuestionType]));
  const bySubmission = new Map<string, { position: number; answer: SubmissionAnswer }[]>();
  const mediaBySubmission = new Map<string, SubmissionLines['media']>();
  for (const answer of answersResult.data ?? []) {
    const questionType = typeOf.get(answer.question_id as string);
    if (Array.isArray(answer.value_json)) {
      const list = mediaBySubmission.get(answer.submission_id as string) ?? [];
      for (const item of answer.value_json) {
        if (typeof item === 'object' && item !== null && typeof (item as { path?: unknown }).path === 'string') {
          const upload = item as { path: string; slot?: unknown };
          list.push({
            path: upload.path,
            slot: typeof upload.slot === 'string' ? upload.slot : '',
            kind: questionType === 'video' ? 'video' : 'photo',
          });
        }
      }
      mediaBySubmission.set(answer.submission_id as string, list);
    }
    const question = numberQuestion.get(answer.question_id as string);
    // A plain number (no unit stored with it) reads in the account's units, with its unit or as a score.
    const value =
      answer.value_number !== null && answer.value_json === null && question
        ? coachNumberText(Number(answer.value_number), question, weightUnit)
        : describeAnswer(
            {
              value_number: answer.value_number as number | string | null,
              value_text: answer.value_text as string | null,
              value_json: answer.value_json,
            },
            questionType,
          );
    if (value === '') continue;
    const list = bySubmission.get(answer.submission_id as string) ?? [];
    list.push({
      position: position.get(answer.question_id as string) ?? Number.MAX_SAFE_INTEGER,
      answer: { questionId: answer.question_id as string, question: answer.question_label as string, answer: value },
    });
    bySubmission.set(answer.submission_id as string, list);
  }

  return submissions.map((row) => ({
    id: row.id,
    clientId: row.client_id,
    forDate: row.for_date,
    submittedAt: row.submitted_at,
    reviewedAt: row.reviewed_at,
    media: mediaBySubmission.get(row.id) ?? [],
    ...linesAndAnswers(bySubmission.get(row.id) ?? []),
  }));
}

function linesAndAnswers(items: { position: number; answer: SubmissionAnswer }[]): { lines: string[]; answers: SubmissionAnswer[] } {
  const answers = [...items].sort((a, b) => a.position - b.position).map((item) => item.answer);
  return { answers, lines: answers.map((item) => `${item.question}: ${item.answer}`) };
}
