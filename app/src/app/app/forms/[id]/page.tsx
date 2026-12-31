import { notFound } from 'next/navigation';
import { LocalDateRedirect } from '@/components/local-date-redirect';
import { isIsoDate } from '@/lib/dates';
import { savedAnswersFor } from '@/lib/client-forms-data';
import type { QuestionType } from '@/lib/forms';
import { isUuid } from '@/lib/input';
import { requireClient } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { SubmitFormForm, type SubmitQuestion } from './submit-form';
import { getT } from '@/lib/language/server';

// The client's view of an assigned form. Row-level security hides forms that are not assigned to this client.
export default async function ClientFormPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ date?: string }>;
}) {
  const t = await getT();
  await requireClient();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const { date } = await searchParams;
  // The server cannot know the device's date, so a missing or bad date sends the browser here with its own date.
  if (!date || !isIsoDate(date)) return <LocalDateRedirect path={`/app/forms/${id}`} />;

  const supabase = await createClient();
  const [formResult, questionsResult] = await Promise.all([
    supabase.from('forms').select('id, title, description, type').eq('id', id).maybeSingle(),
    supabase
      .from('form_questions')
      .select('id, type, label, required, options, unit, min_value, max_value, config')
      .eq('form_id', id)
      .order('position'),
  ]);
  if (formResult.error) throw formResult.error;
  if (questionsResult.error) throw questionsResult.error;
  if (!formResult.data) notFound();

  const form = formResult.data as { id: string; title: string; description: string | null; type: string };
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

  // The answers already sent for this day are shown again. A form that is not a daily log can be sent once for a day,
  // so once it is sent its answers are shown but cannot be changed here.
  const saved = await savedAnswersFor(supabase, form.id, date, questions);
  const locked = saved.sent && form.type !== 'daily_habits';

  return (
    <>
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold">{t(form.title)}</h1>
        {form.description ? <p className="text-neutral-800">{t(form.description)}</p> : null}
        <p className="text-sm text-neutral-700">{t('For {0}', date)}</p>
      </header>
      {questions.length === 0 ? (
        <p className="text-neutral-700">{t('This form has no questions.')}</p>
      ) : (
        <>
          {locked ? <p className="text-sm text-neutral-800">{t('You already sent this form for {0}.', date)}</p> : null}
          <fieldset disabled={locked} className="min-w-0 border-0 p-0">
            <SubmitFormForm formId={form.id} forDate={date} questions={questions} initial={saved.values} />
          </fieldset>
        </>
      )}
    </>
  );
}
