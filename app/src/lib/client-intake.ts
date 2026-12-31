import type { SubmitQuestion } from '@/app/app/forms/[id]/submit-form';
import type { QuestionType } from './forms';
import type { createClient } from './supabase/server';

type ClientSupabase = Awaited<ReturnType<typeof createClient>>;

export type IntakeForm = { id: string; title: string; description: string | null; questions: SubmitQuestion[] };

// The welcome questions, until this client has sent them. Null once they are answered, or when the account has none.
// The database gives the client the form the first time it is asked for, and returns nothing for a coach.
// This runs before every page of the client app. Once the client has sent the welcome questions (almost always), the
// answer comes from one round of two reads at once, instead of the form id first and three more reads after it.
export async function loadPendingIntake(supabase: ClientSupabase): Promise<IntakeForm | null> {
  const [idResult, alreadySent] = await Promise.all([
    supabase.rpc('ensure_client_intake'),
    supabase
      .from('form_submissions')
      .select('id, forms!inner(system_key)')
      .eq('forms.system_key', 'client_intake')
      .limit(1),
  ]);
  const { data: formId, error: idError } = idResult;
  if (idError) throw idError;
  if (!formId) return null;
  // Sent already. When this quick read fails or cannot see the form, the full check below still decides.
  if (!alreadySent.error && (alreadySent.data ?? []).length > 0) return null;
  const id = formId as string;

  const [formResult, sentResult, questionsResult] = await Promise.all([
    supabase.from('forms').select('id, title, description').eq('id', id).maybeSingle(),
    supabase.from('form_submissions').select('id').eq('form_id', id).limit(1),
    supabase
      .from('form_questions')
      .select('id, type, label, required, options, unit, min_value, max_value, config')
      .eq('form_id', id)
      .order('position'),
  ]);
  if (formResult.error) throw formResult.error;
  if (sentResult.error) throw sentResult.error;
  if (questionsResult.error) throw questionsResult.error;
  if ((sentResult.data ?? []).length > 0 || !formResult.data) return null;

  const form = formResult.data as { id: string; title: string; description: string | null };
  const questions: SubmitQuestion[] = (questionsResult.data ?? []).map((row) => ({
    id: row.id as string,
    type: row.type as QuestionType,
    label: row.label as string,
    required: row.required as boolean,
    options: (row.options as string[] | null) ?? [],
    unit: (row.unit as string | null) ?? null,
    min: row.min_value === null ? null : Number(row.min_value),
    max: row.max_value === null ? null : Number(row.max_value),
    config: (row.config as Record<string, unknown> | null) ?? {},
  }));
  return { id: form.id, title: form.title, description: form.description, questions };
}
