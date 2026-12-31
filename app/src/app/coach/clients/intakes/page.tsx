import Link from 'next/link';
import { cardClass, linkClass, sectionTitleClass } from '@/components/styles';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader } from '@/components/ui/page-header';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { IntakeFieldForm, type IntakeQuestion } from './intake-field-form';
import { getT } from '@/lib/language/server';

type IntakeForm = { id: string; title: string; status: string };
type QuestionRow = IntakeQuestion & { form_id: string; position: number };

// The intake forms, and for each question which profile field it fills. A new client's answers update the goal or the
// timezone when they are saved; nothing else in the profile changes from an intake.
export default async function IntakesPage() {
  const t = await getT();
  await requireCoach();
  const supabase = await createClient();
  const [formsResult, questionsResult] = await Promise.all([
    supabase.from('forms').select('id, title, status').eq('type', 'questionnaire').order('title'),
    supabase.from('form_questions').select('id, form_id, position, label, type, profile_field').order('position'),
  ]);
  if (formsResult.error) throw formsResult.error;
  if (questionsResult.error) throw questionsResult.error;
  const forms = (formsResult.data ?? []) as IntakeForm[];
  const questions = (questionsResult.data ?? []) as QuestionRow[];

  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: '/coach/settings', label: t('Settings') }}
        title={t('Intake forms')}
        description={t('Choose which intake question fills in a client’s goal or timezone. Name, email and birth date stay with the coach.')}
      />
      {forms.length === 0 ? (
        <EmptyState
          title={t('No intake forms yet')}
          body={t('Build an intake form first, then come back here to choose what its answers fill in.')}
          action={
            <Link href="/coach/forms/new" className={linkClass}>
              {t('Build an intake form')}
            </Link>
          }
        />
      ) : (
        forms.map((form) => {
          const own = questions.filter((question) => question.form_id === form.id);
          return (
            <section key={form.id} className="space-y-3" aria-labelledby={`intake-${form.id}`}>
              <h2 id={`intake-${form.id}`} className={sectionTitleClass}>
                {t(form.title)}
                {form.status === 'archived' ? ` ${t('(archived)')}` : ''}
              </h2>
              {own.length === 0 ? (
                <p className="text-sm text-neutral-700">{t('This form has no questions yet.')}</p>
              ) : (
                <div className={`${cardClass} divide-y divide-neutral-200 p-0`}>
                  <div className="px-4">
                    {own.map((question) => (
                      <IntakeFieldForm key={`${question.id}|${question.profile_field ?? 'none'}`} question={question} />
                    ))}
                  </div>
                </div>
              )}
            </section>
          );
        })
      )}
    </div>
  );
}
