import Link from 'next/link';
import { linkClass } from '@/components/styles';
import { useT } from '#language';

export default function NotFound() {
  const t = useT();
  return (
    <main className="mx-auto max-w-xl space-y-3 px-4 py-10">
      <h1 className="text-xl font-semibold">{t('Page not found')}</h1>
      <p className="text-neutral-700">
        <Link href="/" className={linkClass}>
          {t('Go to the start page')}
        </Link>
      </p>
    </main>
  );
}
