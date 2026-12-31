import { RecordPanel, type RecordClient } from '@/components/recorder/record-panel';
import { PageHeader } from '@/components/ui/page-header';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { getT } from '@/lib/language/server';

// Record (Tools): the coach records their screen with their camera in a bubble, for example a walk through a client's
// plan for their check-in, and sends the video to that client in Messages. The recorder itself lives in the coach layout,
// so the recording keeps going while the coach moves between pages; this page starts it and sends the result.
export default async function RecordPage() {
  const t = await getT();
  await requireCoach();
  const supabase = await createClient();
  const { data, error } = await supabase.from('clients').select('id, name, status').order('name');
  if (error) throw error;
  const clients: RecordClient[] = ((data ?? []) as { id: string; name: string; status: string }[]).map((row) => ({
    id: row.id,
    name: row.name,
    joined: row.status === 'active',
  }));

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('Record')}
        description={t("Record your screen with your camera in a corner, for example to walk a client through their plan, then send the video to them in Messages.")}
      />
      <RecordPanel clients={clients} />
    </div>
  );
}
