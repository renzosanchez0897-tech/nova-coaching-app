import Link from 'next/link';
import { buttonClass, linkClass, sectionTitleClass } from '@/components/styles';
import { canDeleteForm, FORM_TYPE_LABELS, isFormType } from '@/lib/forms';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { DeleteFormButton } from './delete-form-button';
import { getT } from '@/lib/language/server';

export default async function FormsPage() {
  const t = await getT();
  await requireCoach();
  const supabase = await createClient();
  // The default Weekly check-in and Daily log are made the first time the coach opens Forms. Doing it again does nothing.
  const { error: defaultsError } = await supabase.rpc('ensure_my_default_forms');
  if (defaultsError) throw defaultsError;
  const { data, error } = await supabase
    .from('forms')
    .select('id, title, type, status, system_key')
    .order('created_at', { ascending: false });
  if (error) throw error;
  const forms = (data ?? []) as { id: string; title: string; type: string; status: string; system_key: string | null }[];

  return (
    <>
      <section className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">{t('Forms')}</h1>
        <div className="flex flex-wrap items-center gap-3">
          <Link href="/coach/check-in-form" className={linkClass}>
            {t('Weekly check-in')}
          </Link>
          <Link href="/coach/forms/new" className={buttonClass}>
            {t('New form')}
          </Link>
        </div>
      </section>
      <section className="space-y-3" aria-labelledby="list-title">
        <h2 id="list-title" className={sectionTitleClass}>
          {t('Your forms')}
        </h2>
        {forms.length === 0 ? (
          <p className="text-neutral-700">{t('No forms yet. Create one, then assign it to a client.')}</p>
        ) : (
          <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200 bg-white">
            {forms.map((form) => (
              <li key={form.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                <Link href={`/coach/forms/${form.id}`} className={`${linkClass} font-medium`}>
                  {t(form.title)}
                </Link>
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-sm text-neutral-700">
                    {isFormType(form.type) ? t(FORM_TYPE_LABELS[form.type]) : form.type}
                    {form.status === 'archived' ? ` ${t('· archived')}` : ''}
                  </span>
                  {canDeleteForm(form.system_key) ? (
                    <DeleteFormButton formId={form.id} title={t(form.title)} />
                  ) : (
                    <span className="text-xs text-neutral-600">{t('Default form')}</span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
