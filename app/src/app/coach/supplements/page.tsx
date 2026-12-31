import { createSupplement } from '@/app/_actions/supplements';
import { cardClass, sectionTitleClass } from '@/components/styles';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { SupplementForm } from './supplement-form';
import { getT } from '@/lib/language/server';

type SupplementRow = { id: string; name: string; default_dose: string | null };

// The coach's supplement library. Assign a supplement to a client from the client's page.
export default async function SupplementsPage() {
  const t = await getT();
  await requireCoach();
  const supabase = await createClient();
  const { data, error } = await supabase.from('supplements').select('id, name, default_dose').order('name');
  if (error) throw error;
  const supplements = (data ?? []) as SupplementRow[];

  return (
    <>
      <section className="space-y-4">
        <h1 className="text-2xl font-semibold">{t('Supplements')}</h1>
        <p className="text-sm text-neutral-700">
          {t('Your library of supplements. Assign one to a client with a dose, a timing and dates. Educational wellness tool, not medical advice.')}
        </p>
        <div className={cardClass}>
          <h2 id="add-supplement" className={`${sectionTitleClass} mb-3`}>
            {t('Add a supplement')}
          </h2>
          <SupplementForm action={createSupplement} />
        </div>
      </section>

      <section className="space-y-3" aria-labelledby="library-title">
        <h2 id="library-title" className={sectionTitleClass}>
          {t('Library')}
        </h2>
        {supplements.length === 0 ? (
          <p className="text-neutral-700">{t('No supplements yet.')}</p>
        ) : (
          <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200 bg-white">
            {supplements.map((supplement) => (
              <li key={supplement.id} className="px-4 py-3">
                <p className="font-medium text-neutral-900">{supplement.name}</p>
                <p className="text-sm text-neutral-700">{supplement.default_dose ?? t('No default dose')}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
