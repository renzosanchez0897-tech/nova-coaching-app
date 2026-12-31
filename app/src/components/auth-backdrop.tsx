import type { ReactNode } from 'react';
import '@/app/coach/coach-theme.css';
import './auth-page.css';

// The page around the forms before sign-in: the teal textured band at the top, the NOVA logo and the page's title on it,
// and the form's card below, over the edge of the band.
export function AuthBackdrop({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="auth-page relative min-h-dvh">
      <div aria-hidden="true" className="auth-hero absolute inset-x-0 top-0 h-80" />
      <main className="relative mx-auto max-w-md space-y-6 px-4 py-12">
        <div className="auth-title space-y-4 text-center">
          <p className="flex items-center justify-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element -- a small static SVG needs no image optimisation */}
            <img src="/brand/nova-mark.svg" alt="" width={44} height={44} className="h-11 w-11 brightness-175 saturate-110" />
            <span className="text-2xl font-bold tracking-[0.18em]">NOVA</span>
          </p>
          <h1 className="text-[30px] font-bold leading-tight">{title}</h1>
        </div>
        {children}
      </main>
    </div>
  );
}
