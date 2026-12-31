import Link from 'next/link';
import { buttonBase, buttonVariants } from '@/components/ui/classes';
import { useT } from '#language';

// Opening either address writes a client_export row to the audit log. Links normally load their page in the background, which
// logged an export each time a client's page was opened. So the report waits for the press, and the CSV is a plain download.
export function ExportLinks({ clientId }: { clientId: string }) {
  const t = useT();
  const className = `${buttonBase} ${buttonVariants.secondary}`;
  return (
    <>
      <Link href={`/coach/clients/${clientId}/report`} prefetch={false} className={className}>
        {t('Download report')}
      </Link>
      <a href={`/coach/clients/${clientId}/export/csv`} download className={className}>
        {t('Export CSV')}
      </a>
    </>
  );
}
