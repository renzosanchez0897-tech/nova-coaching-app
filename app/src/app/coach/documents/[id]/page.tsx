import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cardClass, linkClass, sectionTitleClass } from '@/components/styles';
import { formatSize } from '@/lib/documents';
import { isUuid } from '@/lib/input';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { ShareDocumentForm, type ShareableClient } from './share-form';
import { getT } from '@/lib/language/server';

export default async function DocumentDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const t = await getT();
  await requireCoach();
  const { id } = await params;
  if (!isUuid(id)) notFound();

  const supabase = await createClient();
  const [documentResult, clientsResult, sharesResult] = await Promise.all([
    supabase.from('documents').select('id, title, size_bytes').eq('id', id).maybeSingle(),
    supabase.from('clients').select('id, name').order('name'),
    supabase.from('document_shares').select('client_id').eq('document_id', id),
  ]);
  if (documentResult.error) throw documentResult.error;
  if (clientsResult.error) throw clientsResult.error;
  if (sharesResult.error) throw sharesResult.error;
  if (!documentResult.data) notFound();

  const document = documentResult.data as { id: string; title: string; size_bytes: number };
  const shared = new Set((sharesResult.data ?? []).map((row) => row.client_id as string));
  const clients: ShareableClient[] = ((clientsResult.data ?? []) as { id: string; name: string }[]).map((client) => ({
    id: client.id,
    name: client.name,
    shared: shared.has(client.id),
  }));

  return (
    <>
      <section className="space-y-2">
        <p className="text-sm">
          <Link href="/coach/documents" className={linkClass}>
            {t('Back to documents')}
          </Link>
        </p>
        <h1 className="text-2xl font-semibold">{document.title}</h1>
        <p className="text-sm text-neutral-700">{t('PDF · {0}', formatSize(Number(document.size_bytes)))}</p>
      </section>

      <section className="space-y-3" aria-labelledby="share-title">
        <h2 id="share-title" className={sectionTitleClass}>
          {t('Share with clients')}
        </h2>
        <p className="text-sm text-neutral-700">{t('Only the clients ticked here can see and download this document.')}</p>
        <div className={cardClass}>
          <ShareDocumentForm documentId={document.id} clients={clients} />
        </div>
      </section>
    </>
  );
}
