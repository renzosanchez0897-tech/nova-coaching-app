import { cardClass, linkClass, sectionTitleClass } from '@/components/styles';
import { LocalTime } from '@/components/local-time';
import { canUseImport, OWNER_ONLY_MESSAGE } from '@/lib/import/access';
import { batchStatusLabel, IMPORT_TEMPLATE_HREF } from '@/lib/import/labels';
import { isMissingTableError, readableDatabaseError } from '@/lib/import/db-errors';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { ImportFlow } from './import-flow';
import { RollbackBatch } from './rollback-batch';
import { getT } from '@/lib/language/server';

type BatchRow = { id: string; source: string; status: string; created_at: string };

// Import: the owner only. A coach on the team sees the owner message and nothing else on this page.
export default async function ImportPage() {
  const t = await getT();
  const viewer = await requireCoach();
  const access = canUseImport({ role: 'coach', isOwner: viewer.isOwner });

  let batches: BatchRow[] = [];
  let importTablesMissing = false;
  if (access.ok) {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from('import_batches')
      .select('id, source, status, created_at')
      .order('created_at', { ascending: false })
      .limit(20);
    if (error) {
      // The import migrations have not been applied to this database yet. Show that, not a crash.
      if (isMissingTableError(error)) importTablesMissing = true;
      else throw readableDatabaseError(error, 'Past imports could not be loaded');
    }
    batches = (data ?? []) as BatchRow[];
  }

  return (
    <>
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold">{t('Import')}</h1>
        <p className="text-neutral-800">
          {t('Bring in clients, measurements, check-ins, photos, programs, meal plans and logs from one zip file. Nothing is written until you run the import.')}
        </p>
        <p className="text-sm text-neutral-700">{t('Educational wellness tool, not medical advice.')}</p>
      </header>

      {!access.ok ? (
        <section className={cardClass}>
          <p className="text-neutral-800">{t(OWNER_ONLY_MESSAGE)}</p>
        </section>
      ) : (
        <>
          <section className={`${cardClass} space-y-2`} aria-labelledby="template-title">
            <h2 id="template-title" className={sectionTitleClass}>{t('Template')}</h2>
            <p className="text-sm text-neutral-800">
              {t('Start from the template. It is sample data with three invented clients, so you can see the layout before you use your own files.')}
            </p>
            <a href={IMPORT_TEMPLATE_HREF} className={linkClass} download>
              {t('Download the template (sample data, zip)')}
            </a>
          </section>

          <ImportFlow />

          <section className="space-y-3" aria-labelledby="batches-title">
            <h2 id="batches-title" className={sectionTitleClass}>{t('Past imports')}</h2>
            {importTablesMissing ? (
              <p className="text-neutral-800">
                {t('The import tables are not set up on this database yet. The import migrations need to be applied first. Then refresh this page.')}
              </p>
            ) : batches.length === 0 ? (
              <p className="text-neutral-700">{t('No imports yet.')}</p>
            ) : (
              <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200 bg-white">
                {batches.map((batch) => (
                  <li key={batch.id} className="space-y-2 px-4 py-3">
                    <p className="font-medium text-neutral-900">{batch.source}</p>
                    <p className="text-sm text-neutral-700">
                      {t(batchStatusLabel(batch.status))} · <LocalTime iso={batch.created_at} />
                    </p>
                    <p className="font-mono text-xs text-neutral-600">{batch.id}</p>
                    {batch.status === 'applied' ? (
                      <p className="text-sm">
                        <a href={`/coach/import/${batch.id}/report`} className={linkClass} download>
                          {t('Report per client (CSV)')}
                        </a>
                        {' · '}
                        <a href={`/coach/import/${batch.id}/report?part=problems`} className={linkClass} download>
                          {t('Skipped rows and failed photos (CSV)')}
                        </a>
                      </p>
                    ) : null}
                    {batch.status === 'applied' ? <RollbackBatch batchId={batch.id} source={batch.source} /> : null}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </>
  );
}
