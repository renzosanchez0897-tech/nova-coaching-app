import Link from 'next/link';
import type { ReactNode } from 'react';
import { monoLabel } from './classes';
import { useT } from '#language';

// The top of every page: an optional back link, the title, one line on what the page does, and the actions.
export function PageHeader({
  title,
  description,
  back,
  actions,
}: {
  title: string;
  description?: string;
  back?: { href: string; label: string };
  actions?: ReactNode;
}) {
  const t = useT();
  return (
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0 space-y-1">
        {back ? (
          <Link href={back.href} className={`${monoLabel} hover:text-ink`}>
            ← {t(back.label)}
          </Link>
        ) : null}
        <h1 className="text-2xl font-semibold text-ink">{title}</h1>
        {description ? <p className="max-w-2xl text-sm text-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}
