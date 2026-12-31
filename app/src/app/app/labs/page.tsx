import { LocalTime } from '@/components/local-time';
import { OpenUploadButton, RemoveUploadButton } from '@/components/labs/lab-upload-actions';
import { cardClass, sectionTitleClass } from '@/components/styles';
import { formatSize } from '@/lib/documents';
import { requireClient } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { DocumentDownloadButton } from '../documents/download-button';
import { LabUploadForm } from './lab-upload-form';
import { getT } from '@/lib/language/server';

type UploadRow = { id: string; title: string; taken_on: string; size_bytes: number; created_at: string };
type ResultRow = {
  id: string;
  marker: string;
  value: number | string;
  unit: string;
  reference_low: number | string | null;
  reference_high: number | string | null;
  taken_on: string;
};
type DocumentRow = { id: string; title: string; size_bytes: number; created_at: string };

// The client's Labs tab. The client uploads blood work and sees what the coach has confirmed. The documents the coach
// shared are here too, where the Documents tab used to be. Row rules limit every read to this client.
export default async function ClientLabsPage() {
  const t = await getT();
  await requireClient();
  const supabase = await createClient();
  const [uploadsResult, resultsResult, documentsResult] = await Promise.all([
    supabase
      .from('client_lab_uploads')
      .select('id, title, taken_on, size_bytes, created_at')
      .order('created_at', { ascending: false })
      .limit(50),
    supabase
      .from('lab_results')
      .select('id, marker, value, unit, reference_low, reference_high, taken_on')
      .eq('status', 'confirmed')
      .order('taken_on', { ascending: false })
      .limit(200),
    supabase.from('documents').select('id, title, size_bytes, created_at').order('created_at', { ascending: false }),
  ]);
  for (const result of [uploadsResult, resultsResult, documentsResult]) {
    if (result.error) throw result.error;
  }
  const uploads = (uploadsResult.data ?? []) as UploadRow[];
  const results = (resultsResult.data ?? []) as ResultRow[];
  const documents = (documentsResult.data ?? []) as DocumentRow[];

  return (
    <section className="space-y-8" aria-labelledby="labs-title">
      <div className="space-y-2">
        <h1 id="labs-title" className="font-serif text-3xl font-medium">
          {t('Labs')}
        </h1>
        <p className="text-sm text-neutral-700">{t('Upload your blood work. Your coach sees it on their Labs page.')}</p>
      </div>

      <section className={`${cardClass} space-y-4`} aria-labelledby="upload-title">
        <h2 id="upload-title" className={sectionTitleClass}>
          {t('Upload blood work')}
        </h2>
        <LabUploadForm />
      </section>

      <section className="space-y-3" aria-labelledby="uploads-title">
        <h2 id="uploads-title" className={sectionTitleClass}>
          {t('Your uploads')}
        </h2>
        {uploads.length === 0 ? (
          <p className="text-neutral-700">{t('Nothing uploaded yet.')}</p>
        ) : (
          <ul className="space-y-3">
            {uploads.map((upload) => (
              <li key={upload.id} className={`${cardClass} flex flex-wrap items-center justify-between gap-3`}>
                <div>
                  <p className="font-medium text-neutral-900">{upload.title}</p>
                  <p className="text-sm text-neutral-700">
                    {t('Taken {0} · {1} · uploaded', upload.taken_on, formatSize(Number(upload.size_bytes)))} <LocalTime iso={upload.created_at} />
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <OpenUploadButton uploadId={upload.id} title={upload.title} />
                  <RemoveUploadButton uploadId={upload.id} title={upload.title} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3" aria-labelledby="results-title">
        <h2 id="results-title" className={sectionTitleClass}>
          {t('From your coach')}
        </h2>
        {results.length === 0 ? (
          <p className="text-neutral-700">{t('No confirmed results yet.')}</p>
        ) : (
          <ul className={`${cardClass} divide-y divide-neutral-200 p-0`}>
            {results.map((result) => (
              <li key={result.id} className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-3">
                <p className="font-medium text-neutral-900">{result.marker}</p>
                <p className="text-sm text-neutral-800">
                  {t('{0} {1}{2} · taken {3}', Number(result.value), result.unit, result.reference_low !== null && result.reference_high !== null
                    ? t(' · reference {0} to {1}', Number(result.reference_low), Number(result.reference_high))
                    : '', result.taken_on)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3" aria-labelledby="shared-title">
        <h2 id="shared-title" className={sectionTitleClass}>
          {t('Shared by your coach')}
        </h2>
        {documents.length === 0 ? (
          <p className="text-neutral-700">{t('Your coach has not shared any documents with you yet.')}</p>
        ) : (
          <ul className="space-y-3">
            {documents.map((doc) => (
              <li key={doc.id} className={`${cardClass} flex flex-wrap items-center justify-between gap-3`}>
                <div>
                  <p className="font-medium text-neutral-900">{doc.title}</p>
                  <p className="text-sm text-neutral-700">
                    {t('PDF · {0} · added', formatSize(Number(doc.size_bytes)))} <LocalTime iso={doc.created_at} />
                  </p>
                </div>
                <DocumentDownloadButton documentId={doc.id} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className="text-sm text-neutral-600">{t('Educational wellness tool, not medical advice.')}</p>
    </section>
  );
}
