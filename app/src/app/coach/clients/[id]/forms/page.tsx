import { notFound } from 'next/navigation';
import { LocalTime } from '@/components/local-time';
import { cardClass, sectionTitleClass } from '@/components/styles';
import { EmptyState } from '@/components/ui/empty-state';
import { isUuid } from '@/lib/input';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { getT } from '@/lib/language/server';

type FormAssignmentRow = {
  id: string;
  form_type: string;
  started_at: string;
  ended_at: string | null;
  forms: { title: string } | null;
};

const TYPE_LABEL: Record<string, string> = {
  check_in: 'Check-in',
  daily_habits: 'Daily habits',
  questionnaire: 'Questionnaire',
};

// The forms the coach has given this client, and when each one started or ended. Read only for now.
export default async function FormsPage({ params }: { params: Promise<{ id: string }> }) {
  const t = await getT();
  await requireCoach();
  const { id } = await params;
  if (!isUuid(id)) notFound();

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('form_assignments')
    .select('id, form_type, started_at, ended_at, forms(title)')
    .eq('client_id', id)
    .order('started_at', { ascending: false });
  if (error) throw error;
  const assignments = (data ?? []) as unknown as FormAssignmentRow[];

  return (
    <section className="space-y-3" aria-labelledby="forms-title">
      <h2 id="forms-title" className={sectionTitleClass}>
        {t('Forms')}
      </h2>
      <p className="text-sm text-neutral-700">{t('Forms given to this client. Assigning forms here is not on yet.')}</p>
      {assignments.length === 0 ? (
        <EmptyState title={t('No forms given yet')} body={t('Forms the coach gives this client show here.')} />
      ) : (
        <ul className={`${cardClass} divide-y divide-neutral-200 p-0`}>
          {assignments.map((row) => (
            <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
              <div>
                <p className="font-medium text-neutral-900">{t.maybe(row.forms?.title) ?? t('Form')}</p>
                <p className="text-sm text-neutral-700">{t(TYPE_LABEL[row.form_type]) ?? row.form_type}</p>
              </div>
              <p className="text-sm text-neutral-700">
                {t('From')} <LocalTime iso={row.started_at} />
                {row.ended_at ? (
                  <>
                    {t(' to')} <LocalTime iso={row.ended_at} />
                  </>
                ) : (
                  t(', open-ended')
                )}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
