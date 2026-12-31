import { notFound } from 'next/navigation';
import { LabResultForm } from '@/components/labs/lab-result-form';
import { LabResultsTable, type LabRow } from '@/components/labs/lab-results-table';
import { cardClass, sectionTitleClass } from '@/components/styles';
import { EmptyState } from '@/components/ui/empty-state';
import { localIsoDate } from '@/lib/dates';
import { isUuid } from '@/lib/input';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { getT } from '@/lib/language/server';

type ResultRow = {
  id: string;
  client_id: string;
  marker: string;
  value: number | string;
  unit: string;
  reference_low: number | string | null;
  reference_high: number | string | null;
  taken_on: string;
  status: 'pending' | 'confirmed';
  confirmed_at: string | null;
};

// This client's lab results. The coach enters and confirms them here as well as on the Labs page.
export default async function ClientLabsPage({ params }: { params: Promise<{ id: string }> }) {
  const t = await getT();
  await requireCoach();
  const { id } = await params;
  if (!isUuid(id)) notFound();

  const supabase = await createClient();
  const { data: client, error: clientError } = await supabase.from('clients').select('id, name').eq('id', id).maybeSingle();
  if (clientError) throw clientError;
  if (!client) notFound();

  const { data, error } = await supabase
    .from('lab_results')
    .select('id, client_id, marker, value, unit, reference_low, reference_high, taken_on, status, confirmed_at')
    .eq('client_id', id)
    .order('taken_on', { ascending: false })
    .limit(300);
  if (error) throw error;

  const name = client.name as string;
  const rows: LabRow[] = ((data ?? []) as ResultRow[]).map((row) => ({
    id: row.id,
    clientId: row.client_id,
    clientName: name,
    marker: row.marker,
    value: Number(row.value),
    unit: row.unit,
    referenceLow: row.reference_low === null ? null : Number(row.reference_low),
    referenceHigh: row.reference_high === null ? null : Number(row.reference_high),
    takenOn: row.taken_on,
    status: row.status,
    confirmedAt: row.confirmed_at,
  }));
  const pending = rows.filter((row) => row.status === 'pending');
  const confirmed = rows.filter((row) => row.status === 'confirmed');

  return (
    <div className="space-y-8">
      <section className="space-y-3" aria-labelledby="labs-add-title">
        <h2 id="labs-add-title" className={sectionTitleClass}>
          {t('Add a result')}
        </h2>
        <div className={cardClass}>
          <LabResultForm clientId={id} today={localIsoDate()} />
        </div>
      </section>

      <section className="space-y-3" aria-labelledby="labs-pending-title">
        <h2 id="labs-pending-title" className={sectionTitleClass}>
          {t('Waiting for your confirmation')}
        </h2>
        {pending.length === 0 ? (
          <p className="text-sm text-neutral-700">{t('Nothing waiting.')}</p>
        ) : (
          <LabResultsTable rows={pending} showClient={false} />
        )}
      </section>

      <section className="space-y-3" aria-labelledby="labs-confirmed-title">
        <h2 id="labs-confirmed-title" className={sectionTitleClass}>
          {t('Confirmed')}
        </h2>
        {confirmed.length === 0 ? (
          <EmptyState title={t('No confirmed results')} body={t('Results count here once you confirm them.')} />
        ) : (
          <LabResultsTable rows={confirmed} showClient={false} />
        )}
      </section>
    </div>
  );
}
