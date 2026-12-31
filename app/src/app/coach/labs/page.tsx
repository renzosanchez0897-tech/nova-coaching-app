import { LabResultForm } from '@/components/labs/lab-result-form';
import { LabResultsTable, type LabRow } from '@/components/labs/lab-results-table';
import { OpenUploadButton } from '@/components/labs/lab-upload-actions';
import { LocalTime } from '@/components/local-time';
import { cardClass, sectionTitleClass } from '@/components/styles';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader } from '@/components/ui/page-header';
import { loadRoster } from '@/lib/clients/workspace';
import { localIsoDate } from '@/lib/dates';
import { formatSize } from '@/lib/documents';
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

type UploadRow = {
  id: string;
  client_id: string;
  title: string;
  taken_on: string;
  size_bytes: number;
  created_at: string;
};

const CONFIRMED_SHOWN = 50;
const UPLOADS_SHOWN = 100;

// Lab results across the roster. A result counts for a client only after you confirm it here or on the client's Labs tab.
export default async function LabsPage() {
  const t = await getT();
  await requireCoach();
  const today = localIsoDate();
  const supabase = await createClient();

  const [roster, result, uploadsResult] = await Promise.all([
    loadRoster(supabase, today),
    supabase
      .from('lab_results')
      .select('id, client_id, marker, value, unit, reference_low, reference_high, taken_on, status, confirmed_at')
      .order('taken_on', { ascending: false })
      .limit(300),
    // Blood work the clients uploaded on their Labs tab. Row rules limit this to the coach's own account.
    supabase
      .from('client_lab_uploads')
      .select('id, client_id, title, taken_on, size_bytes, created_at')
      .order('created_at', { ascending: false })
      .limit(UPLOADS_SHOWN),
  ]);
  if (result.error) throw result.error;
  if (uploadsResult.error) throw uploadsResult.error;

  const names = new Map(roster.map((row) => [row.id, row.name]));
  const rows = ((result.data ?? []) as ResultRow[]).map(toLabRow(names));
  const pending = rows.filter((row) => row.status === 'pending');
  const confirmed = rows.filter((row) => row.status === 'confirmed').slice(0, CONFIRMED_SHOWN);
  const clients = roster.map((row) => ({ id: row.id, name: row.name })).sort((a, b) => a.name.localeCompare(b.name));
  const uploads = ((uploadsResult.data ?? []) as UploadRow[]).map((row) => ({
    id: row.id,
    clientName: names.get(row.client_id) ?? 'Client',
    title: t(row.title),
    takenOn: row.taken_on,
    sizeBytes: Number(row.size_bytes),
    createdAt: row.created_at,
  }));

  return (
    <div className="space-y-8">
      <PageHeader
        title={t('Labs')}
        description={t('Lab markers you enter for a client. Each one waits for your confirmation before it counts. Clients do not see lab results yet.')}
      />

      <section className="space-y-3" aria-labelledby="waiting-title">
        <h2 id="waiting-title" className={sectionTitleClass}>
          {t('Waiting for your confirmation ({0})', pending.length)}
        </h2>
        {pending.length === 0 ? (
          <EmptyState title={t('Nothing waiting')} body={t('Results you enter show here until you confirm them.')} />
        ) : (
          <LabResultsTable rows={pending} showClient />
        )}
      </section>

      <section className="space-y-3" aria-labelledby="add-title">
        <h2 id="add-title" className={sectionTitleClass}>
          {t('Add a result')}
        </h2>
        <div className={cardClass}>
          {clients.length === 0 ? (
            <p className="text-sm text-neutral-700">{t('Add a client first.')}</p>
          ) : (
            <LabResultForm clients={clients} today={today} />
          )}
        </div>
      </section>

      <section className="space-y-3" aria-labelledby="confirmed-title">
        <h2 id="confirmed-title" className={sectionTitleClass}>
          {t('Confirmed')}
        </h2>
        {confirmed.length === 0 ? (
          <p className="text-sm text-neutral-700">{t('No confirmed results yet.')}</p>
        ) : (
          <LabResultsTable rows={confirmed} showClient />
        )}
      </section>

      <section className="space-y-3" aria-labelledby="uploads-title">
        <h2 id="uploads-title" className={sectionTitleClass}>
          {t('Uploaded by clients')}
        </h2>
        {uploads.length === 0 ? (
          <EmptyState title={t('No uploads yet')} body={t('Blood work your clients upload on their Labs tab shows here.')} />
        ) : (
          <ul className="space-y-3">
            {uploads.map((upload) => (
              <li key={upload.id} className={`${cardClass} flex flex-wrap items-center justify-between gap-3`}>
                <div>
                  <p className="font-medium text-neutral-900">{upload.title}</p>
                  <p className="text-sm text-neutral-700">
                    {t('{0} · taken {1} · {2} · uploaded ', upload.clientName, upload.takenOn, formatSize(upload.sizeBytes))}
                    <LocalTime iso={upload.createdAt} />
                  </p>
                </div>
                <OpenUploadButton uploadId={upload.id} title={upload.title} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

// Turns a database row into the table's row. Numeric columns can arrive as strings, so they are converted here.
// Not exported: a page file may export only the page itself.
function toLabRow(names: Map<string, string>) {
  return (row: ResultRow): LabRow => ({
    id: row.id,
    clientId: row.client_id,
    clientName: names.get(row.client_id) ?? 'Client',
    marker: row.marker,
    value: Number(row.value),
    unit: row.unit,
    referenceLow: row.reference_low === null ? null : Number(row.reference_low),
    referenceHigh: row.reference_high === null ? null : Number(row.reference_high),
    takenOn: row.taken_on,
    status: row.status,
    confirmedAt: row.confirmed_at,
  });
}
