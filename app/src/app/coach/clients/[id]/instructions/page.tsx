import { notFound } from 'next/navigation';
import { sectionTitleClass } from '@/components/styles';
import { LocalTime } from '@/components/local-time';
import { loadInstructions } from '@/lib/clients/workspace';
import { isUuid } from '@/lib/input';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { InstructionsForm } from './instructions-form';
import { getT } from '@/lib/language/server';

// The instructions document: the text the client sees in their app, and when it last changed.
export default async function InstructionsPage({ params }: { params: Promise<{ id: string }> }) {
  const t = await getT();
  await requireCoach();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const instructions = await loadInstructions(await createClient(), id);

  return (
    <section className="space-y-3" aria-labelledby="instructions-title">
      <h2 id="instructions-title" className={sectionTitleClass}>
        {t('Instructions')}
      </h2>
      <p className="text-sm text-neutral-700">{t('The client sees this text in their app.')}</p>
      <InstructionsForm key={instructions?.updated_at ?? 'none'} clientId={id} body={instructions?.body ?? ''} />
      {instructions ? (
        <p className="text-xs text-neutral-600">
          {t('Last changed')} <LocalTime iso={instructions.updated_at} />
        </p>
      ) : null}
    </section>
  );
}
