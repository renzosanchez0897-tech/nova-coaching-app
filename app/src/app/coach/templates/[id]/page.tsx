import Link from 'next/link';
import { notFound } from 'next/navigation';
import { linkClass } from '@/components/styles';
import { TemplateBuilder } from '@/components/workout-template/builder';
import { isUuid } from '@/lib/input';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { loadLibraryPage, loadTemplateDraft } from '@/lib/workout-template-data';
import { getT } from '@/lib/language/server';

// Edit a program. Changes apply to workouts assigned from now on; the ones already on a client's calendar do not change.
export default async function EditTemplatePage({ params }: { params: Promise<{ id: string }> }) {
  const t = await getT();
  await requireCoach();
  const { id } = await params;
  if (!isUuid(id)) notFound();

  const supabase = await createClient();
  const [loaded, library] = await Promise.all([
    loadTemplateDraft(supabase, id),
    loadLibraryPage(supabase, { query: '', type: 'all', muscle: 'all', offset: 0 }),
  ]);
  if (!loaded) notFound();

  return (
    <div className="space-y-4">
      <p className="text-sm">
        <Link href="/coach/workouts" className={linkClass}>
          {t('Back to workouts')}
        </Link>
      </p>
      <TemplateBuilder templateId={id} initialDraft={loaded.draft} initialLibrary={library} />
    </div>
  );
}
