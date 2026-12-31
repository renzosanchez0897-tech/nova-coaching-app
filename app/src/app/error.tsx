'use client';

import { useT } from '#language';

// Shown when a page fails to load. Try again re-renders the page. Nothing is lost on the server.
export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useT();
  return (
    <main className="mx-auto max-w-xl space-y-4 px-4 py-10">
      <h1 className="text-xl font-semibold">{t('Something went wrong')}</h1>
      <p className="text-neutral-700">{t('The page could not load. Try again. If it keeps happening, sign out and sign in again.')}</p>
      <button
        type="button"
        onClick={() => reset()}
        className="inline-flex min-h-11 items-center rounded-md bg-primary px-4 py-2 font-medium text-white hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        {t('Try again')}
      </button>
    </main>
  );
}
