import Link from 'next/link';
import { cardClass, linkClass, sectionTitleClass } from '@/components/styles';
import { LocalTime } from '@/components/local-time';
import { formatSize } from '@/lib/documents';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { UploadDocumentForm } from './upload-form';
import { getT } from '@/lib/language/server';

export default async function DocumentsPage() {
  const t = await getT();
  await requireCoach();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('documents')
    .select('id, title, size_bytes, created_at')
    .order('created_at', { ascending: false });
  if (error) throw error;
  const documents = (data ?? []) as { id: string; title: string; size_bytes: number; created_at: string }[];

  return (
    <>
      <section className="space-y-4">
        <h1 className="text-2xl font-semibold">{t('Documents')}</h1>
        <div className={cardClass}>
          <h2 className={`${sectionTitleClass} mb-3`}>{t('Upload a PDF')}</h2>
          <UploadDocumentForm />
        </div>
      </section>

      <section className="space-y-3" aria-labelledby="list-title">
        <h2 id="list-title" className={sectionTitleClass}>
          {t('Your documents')}
        </h2>
        {documents.length === 0 ? (
          <p className="text-neutral-700">{t('No documents yet. Upload a PDF, then share it with a client.')}</p>
        ) : (
          <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200 bg-white">
            {documents.map((document) => (
              <li key={document.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                <Link href={`/coach/documents/${document.id}`} className={`${linkClass} font-medium`}>
                  {document.title}
                </Link>
                <span className="text-sm text-neutral-700">
                  {t('{0} · added', formatSize(Number(document.size_bytes)))} <LocalTime iso={document.created_at} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
