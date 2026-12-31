import Link from 'next/link';
import { linkClass } from '@/components/styles';
import { TemplateBuilder } from '@/components/workout-template/builder';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { loadLibraryPage } from '@/lib/workout-template-data';
import { newDayDraft, type TemplateDraft } from '@/lib/workout-templates';
import { getT } from '@/lib/language/server';

// A new program: one Day 1 to start, and the exercise library beside it.
export default async function NewTemplatePage() {
  const t = await getT();
  await requireCoach();
  const supabase = await createClient();
  const library = await loadLibraryPage(supabase, { query: '', type: 'all', muscle: 'all', offset: 0 });
  const draft: TemplateDraft = { name: '', notes: '', days: [newDayDraft('day-0', 0)] };

  return (
    <div className="space-y-4">
      <p className="text-sm">
        <Link href="/coach/workouts" className={linkClass}>
          {t('Back to workouts')}
        </Link>
      </p>
      <TemplateBuilder templateId={null} initialDraft={draft} initialLibrary={library} />
    </div>
  );
}
