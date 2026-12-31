import Link from 'next/link';
import { notFound } from 'next/navigation';
import { FormMediaLinks } from '@/components/form-media-links';
import { LocalTime } from '@/components/local-time';
import { cardClass, linkClass, sectionTitleClass } from '@/components/styles';
import { AnswerList } from '@/components/answer-list';
import { loadFormSubmissionLines } from '@/lib/coach-form-reads';
import { FORM_TYPE_LABELS, isFormType, isChoiceType, type QuestionType } from '@/lib/forms';
import { isUuid } from '@/lib/input';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { AssignFormForm, type AssignableClient } from './assign-form';
import { getT } from '@/lib/language/server';
import type { Translate } from '@/lib/language/translate';

type QuestionRow = {
  id: string;
  type: QuestionType;
  label: string;
  required: boolean;
  options: string[] | null;
  unit: string | null;
  min_value: number | null;
  max_value: number | null;
};

function describeQuestion(question: QuestionRow, t: Translate): string {
  const parts: string[] = [t(question.type.replace('_', ' '))];
  if (question.required) parts.push(t('required'));
  if (question.min_value !== null || question.max_value !== null) {
    parts.push(t('from {0} to {1}', question.min_value ?? '-', `${question.max_value ?? '-'}${question.unit ? ` ${t(question.unit)}` : ''}`));
  }
  if (isChoiceType(question.type) && question.options) parts.push(t('options: {0}', question.options.map((option) => t(option)).join(', ')));
  return parts.join(' · ');
}

export default async function FormDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const t = await getT();
  await requireCoach();
  const { id } = await params;
  if (!isUuid(id)) notFound();

  const supabase = await createClient();
  const [formResult, questionsResult, clientsResult, assignmentsResult] = await Promise.all([
    supabase.from('forms').select('id, title, description, type, status').eq('id', id).maybeSingle(),
    supabase
      .from('form_questions')
      .select('id, type, label, required, options, unit, min_value, max_value')
      .eq('form_id', id)
      .order('position'),
    supabase.from('clients').select('id, name').order('name'),
    supabase.from('form_assignments').select('client_id').eq('form_id', id).is('ended_at', null),
  ]);
  if (formResult.error) throw formResult.error;
  if (questionsResult.error) throw questionsResult.error;
  if (clientsResult.error) throw clientsResult.error;
  if (assignmentsResult.error) throw assignmentsResult.error;
  if (!formResult.data) notFound();

  const form = formResult.data as { id: string; title: string; description: string | null; type: string; status: string };
  const questions = (questionsResult.data ?? []) as QuestionRow[];
  const assigned = new Set((assignmentsResult.data ?? []).map((row) => row.client_id as string));
  const clients: AssignableClient[] = ((clientsResult.data ?? []) as { id: string; name: string }[]).map((client) => ({
    id: client.id,
    name: client.name,
    assigned: assigned.has(client.id),
  }));
  const names = new Map(clients.map((client) => [client.id, client.name]));
  const answers = await loadFormSubmissionLines(supabase, form.id, { limit: 50 });

  return (
    <>
      <section className="space-y-2">
        <p className="text-sm">
          <Link href="/coach/forms" className={linkClass}>
            {t('Back to forms')}
          </Link>
        </p>
        <h1 className="text-2xl font-semibold">{t(form.title)}</h1>
        <p className="text-sm text-neutral-700">
          {isFormType(form.type) ? t(FORM_TYPE_LABELS[form.type]) : form.type}
          {form.status === 'archived' ? ` ${t('· archived')}` : ''}
        </p>
        {form.description ? <p className="text-neutral-800">{t(form.description)}</p> : null}
      </section>

      <section className="space-y-3" aria-labelledby="questions-title">
        <h2 id="questions-title" className={sectionTitleClass}>
          {t('Questions')}
        </h2>
        {questions.length === 0 ? (
          <p className="text-neutral-700">{t('This form has no questions.')}</p>
        ) : (
          <ol className={`${cardClass} list-decimal space-y-2 pl-8`}>
            {questions.map((question) => (
              <li key={question.id}>
                <span className="font-medium text-neutral-900">{t(question.label)}</span>
                <span className="block text-sm text-neutral-700">{describeQuestion(question, t)}</span>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className="space-y-3" aria-labelledby="answers-title">
        <h2 id="answers-title" className={sectionTitleClass}>
          {t('Answers ({0})', answers.length)}
        </h2>
        {answers.length === 0 ? (
          <p className="text-neutral-700">{t('No answers yet. Answers sent by the clients this form is assigned to show here.')}</p>
        ) : (
          <ul className="space-y-3">
            {answers.map((row) => (
              <li key={row.id} className={`${cardClass} space-y-1`}>
                <p className="font-medium text-neutral-900">{names.get(row.clientId) ?? t('Client')}</p>
                <p className="text-sm text-neutral-700">{t('For {0}', row.forDate)}</p>
                <FormMediaLinks media={row.media} />
                <AnswerList answers={row.answers} />
                <p className="text-xs text-neutral-600">
                  {t('Sent')} <LocalTime iso={row.submittedAt} />
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3" aria-labelledby="assign-title">
        <h2 id="assign-title" className={sectionTitleClass}>
          {t('Assign to clients')}
        </h2>
        <div className={cardClass}>
          <AssignFormForm formId={form.id} clients={clients} />
        </div>
      </section>
    </>
  );
}
