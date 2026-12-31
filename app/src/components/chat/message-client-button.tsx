'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { buttonBase, buttonVariants } from '@/components/ui/classes';
import { chatOpenHref } from '@/lib/chat-href';
import { useT } from '#language';

// The Message button on a client's pages. It keeps the page the coach is on and opens the side chat beside it.
export function MessageClientButton({ clientId }: { clientId: string }) {
  const t = useT();
  const pathname = usePathname();
  const search = useSearchParams();
  return (
    <Link
      href={chatOpenHref(pathname, search.toString(), clientId)}
      scroll={false}
      className={`${buttonBase} ${buttonVariants.primary}`}
    >
      {t('Message')}
    </Link>
  );
}
