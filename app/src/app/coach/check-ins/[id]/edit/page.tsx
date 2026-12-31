import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cardClass, linkClass } from '@/components/styles';
import { savedValues, type QuestionDef, type QuestionType, type SavedAnswer } from '@/lib/forms';
import { isUuid } from '@/lib/input';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { CoachEditForm } from './coach-edit-form';
import { getT } from '@/lib/language/server';

// Edit the answers of one weekly check-in.
export default async function EditCheckInPage({ params }: { params: Promise<{ id: string }> }) {
  const t = await getT();
  await requireCoach();
  const { id } = await params;
  if (!isUuid(id)) notFound();

  const supabase = await createClient();
  const { data: submission, error: submissionError } = await supabase
    .from('form_submissions')
    .select('id, form_id, client_id, for_date')
    .eq('id', id)
    .maybeSingle();
  if (submissionError) throw submissionError;
  if (!submission) notFound();

  const [questionsResult, answersResult, clientResult] = await Promise.all([
    supabase
      .from('form_questions')
      .select('id, type, label, required, options, unit, min_value, max_value, config')
      .eq('form_id', submission.form_id as string)
      .order('position'),
    supabase.from('form_answers').select('question_id, value_number, value_text, value_json').eq('submission_id', id),
    supabase.from('clients').select('name').eq('id', submission.client_id as string).maybeSingle(),
  ]);
  if (questionsResult.error) throw questionsResult.error;
  if (answersResult.error) throw answersResult.error;

  const questions: (QuestionDef & { config: Record<string, unknown> })[] = (questionsResult.data ?? []).map((row) => ({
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
  const initial = savedValues(questions, (answersResult.data ?? []) as SavedAnswer[]);
  const name = (clientResult.data as { name: string } | null)?.name ?? 'Client';

  return (
    <section className="space-y-6" aria-labelledby="edit-title">
      <p className="text-sm">
        <Link href="/coach/check-ins" className={linkClass}>
          {t('Back to check-ins')}
        </Link>
      </p>
      <header className="space-y-1">
        <h1 id="edit-title" className="text-2xl font-semibold">
          {t('Edit check-in')}
        </h1>
        <p className="text-sm text-neutral-700">
          {t('{0}, week of {1}', name, submission.for_date as string)}
        </p>
      </header>
      <div className={cardClass}>
        <CoachEditForm id={id} questions={questions} initial={initial} />
      </div>
    </section>
  );
}
