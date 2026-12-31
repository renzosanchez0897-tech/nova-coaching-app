import type { createClient } from '@/lib/supabase/server';
import { savedValues, type QuestionDef, type QuestionType, type SavedAnswer } from '@/lib/forms';

// A form a coach assigned to this client, for one kind of page: its questions, and the answers saved for the day.
export type AssignedForm = {
  id: string;
  title: string;
  questions: (QuestionDef & { config: Record<string, unknown> })[];
  initial: Record<string, string | string[]>;
};

type ClientSupabase = Awaited<ReturnType<typeof createClient>>;

type AssignmentRow = { form_id: string; forms: { id: string; title: string; type: string } | null };

// The first active form of the given type this client is assigned, with the answers already saved for forDate.
// Row-level security limits every read to this client's own assignments and answers.
export async function loadAssignedForm(
  supabase: ClientSupabase,
  type: 'daily_habits' | 'check_in',
  forDate: string,
): Promise<AssignedForm | null> {
  const { data: rows, error: assignmentError } = await supabase
    .from('form_assignments')
    .select('form_id, forms(id, title, type)')
    .is('ended_at', null)
    .order('started_at');
  if (assignmentError) throw assignmentError;
  const match = ((rows ?? []) as unknown as AssignmentRow[]).find((row) => row.forms !== null && row.forms.type === type);
  if (!match || !match.forms) return null;

  return loadFormFor(supabase, match.forms, forDate);
}

// One form's questions, and the answers saved for the day.
export async function loadFormFor(supabase: ClientSupabase, form: { id: string; title: string }, forDate: string): Promise<AssignedForm> {
  const formId = form.id;
  const [questionsResult, submissionResult] = await Promise.all([
    supabase
      .from('form_questions')
      .select('id, type, label, required, options, unit, min_value, max_value, config')
      .eq('form_id', formId)
      .order('position'),
    supabase.from('form_submissions').select('id').eq('form_id', formId).eq('for_date', forDate).maybeSingle(),
  ]);
  if (questionsResult.error) throw questionsResult.error;
  if (submissionResult.error) throw submissionResult.error;

  const questions: AssignedForm['questions'] = (questionsResult.data ?? []).map((row) => ({
    id: row.id as string,
    type: row.type as QuestionType,
    label: row.label as string,
    required: row.required as boolean,
    options: (row.options as string[] | null) ?? [],
    min: row.min_value === null ? null : Number(row.min_value),
    max: row.max_value === null ? null : Number(row.max_value),
    unit: (row.unit as string | null) ?? null,
    config: (row.config as Record<string, unknown> | null) ?? {},
  }));

  let answers: SavedAnswer[] = [];
  const submission = submissionResult.data as { id: string } | null;
  if (submission) {
    const { data: answerRows, error: answerError } = await supabase
      .from('form_answers')
      .select('question_id, value_number, value_text, value_json')
      .eq('submission_id', submission.id);
    if (answerError) throw answerError;
    answers = (answerRows ?? []) as SavedAnswer[];
  }

  return { id: formId, title: form.title, questions, initial: savedValues(questions, answers) };
}

// The answers this client already sent for one form on one day, in the shape the form fields read. `sent` is true when
// a submission exists for that day. Row-level security limits the reads to this client's own answers.
export async function savedAnswersFor(
  supabase: ClientSupabase,
  formId: string,
  forDate: string,
  questions: QuestionDef[],
): Promise<{ sent: boolean; values: Record<string, string | string[]> }> {
  const { data: submission, error: submissionError } = await supabase
    .from('form_submissions')
    .select('id')
    .eq('form_id', formId)
    .eq('for_date', forDate)
    .maybeSingle();
  if (submissionError) throw submissionError;
  if (!submission) return { sent: false, values: {} };

  const { data: answerRows, error: answerError } = await supabase
    .from('form_answers')
    .select('question_id, value_number, value_text, value_json')
    .eq('submission_id', (submission as { id: string }).id);
  if (answerError) throw answerError;
  return { sent: true, values: savedValues(questions, (answerRows ?? []) as SavedAnswer[]) };
}
