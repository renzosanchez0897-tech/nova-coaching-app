import { PageHeader } from '@/components/ui/page-header';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { PhaseForm, type PhaseRow } from './phase-form';
import { getT } from '@/lib/language/server';

// The program phases of the account. A client's own phase, and its history, are on the client's overview.
export default async function PhasesSettingsPage() {
  const t = await getT();
  await requireCoach();
  const supabase = await createClient();
  const { data, error } = await supabase.from('phases').select('id, name, description, color').order('position');
  if (error) throw error;
  const phases = (data ?? []) as PhaseRow[];

  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: '/coach/settings', label: t('Settings') }}
        title={t('Program phases')}
        description={t('The phases a client moves through. Rename, describe and colour them here. Moving a client is done on their overview.')}
      />
      <ul className="space-y-4">
        {phases.map((phase) => (
          <li key={phase.id}>
            <PhaseForm key={`${phase.name}|${phase.description}|${phase.color}`} phase={phase} />
          </li>
        ))}
      </ul>
    </div>
  );
}
