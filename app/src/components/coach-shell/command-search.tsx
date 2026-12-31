'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, useTransition } from 'react';
import { searchApp, type SearchResult } from '@/app/_actions/tools';
import { focusRing } from '@/components/ui/classes';
import { useT } from '#language';

// The search in the top bar. ⌘K (or Ctrl+K) puts the cursor in it. Results are pages and this account's clients.
export function CommandSearch() {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [result, setResult] = useState<SearchResult | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        input.current?.focus();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  function onChange(value: string) {
    setQuery(value);
    if (value.trim() === '') {
      setResult(null);
      return;
    }
    startTransition(async () => {
      setResult(await searchApp(value));
    });
  }

  const hasResults = result?.ok && (result.pages.length > 0 || result.clients.length > 0);

  return (
    <div className="relative w-full max-w-md">
      <label htmlFor="coach-search" className="sr-only">
        {t('Search clients and pages')}
      </label>
      <input
        id="coach-search"
        ref={input}
        type="search"
        value={query}
        onChange={(event) => onChange(event.target.value)}
        placeholder={t('Search clients and pages  ⌘K')}
        autoComplete="off"
        className={`min-h-11 w-full rounded-[var(--radius-control)] border border-line bg-surface px-3 text-sm text-ink placeholder:text-muted ${focusRing}`}
      />
      {query.trim() !== '' ? (
        <div className="absolute left-0 right-0 top-full z-30 mt-2 rounded-[var(--radius-card)] border border-line bg-surface p-3 shadow-lg">
          {pending ? <p className="text-sm text-muted">{t('Searching…')}</p> : null}
          {result && !result.ok ? <p className="text-sm text-bad">{t(result.message)}</p> : null}
          {result?.ok && !hasResults ? <p className="text-sm text-muted">{t('Nothing matches that.')}</p> : null}
          {result?.ok && result.pages.length > 0 ? (
            <ul className="mb-2 space-y-1">
              {result.pages.map((page) => (
                <li key={page.href}>
                  <Link href={page.href} className="block min-h-9 rounded-md px-2 py-1 text-sm text-ink hover:bg-canvas" onClick={() => onChange('')}>
                    {t(page.label)}
                  </Link>
                </li>
              ))}
            </ul>
          ) : null}
          {result?.ok && result.clients.length > 0 ? (
            <ul className="space-y-1">
              {result.clients.map((client) => (
                <li key={client.id}>
                  <Link href={`/coach/clients/${client.id}`} className="block min-h-9 rounded-md px-2 py-1 text-sm text-ink hover:bg-canvas" onClick={() => onChange('')}>
                    {client.name}
                  </Link>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
