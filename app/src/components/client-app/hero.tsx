import type { ReactNode } from 'react';

// The hero at the top of a tab: a full-bleed block of the primary colour under the top bar, with an eyebrow line
// (a dash and spaced capitals), a large title and a softer subtitle. `aside` sits on the right, such as an avatar.
// `children` sit under the title, inside the hero, such as the training plan's day chips.
export function Hero({
  eyebrow,
  title,
  subtitle,
  aside,
  overlap = false,
  children,
}: {
  eyebrow: string;
  title: ReactNode;
  subtitle?: ReactNode;
  aside?: ReactNode;
  // Leaves room at the bottom for a card that overlaps the hero.
  overlap?: boolean;
  children?: ReactNode;
}) {
  return (
    <section className={`client-hero relative mx-[calc(50%-50vw)] px-4 pt-24 ${overlap ? 'pb-24' : 'pb-8'}`}>
      <div className="mx-auto flex max-w-2xl items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-3 text-[12px] font-semibold uppercase tracking-[0.2em] text-white/80">
            <span aria-hidden="true" className="h-px w-6 bg-white/70" />
            {eyebrow}
          </p>
          <h1 className="mt-3 text-[30px] font-bold leading-[1.15] text-white min-[400px]:text-[32px] sm:text-[38px]">{title}</h1>
          {subtitle ? <p className="mt-3 max-w-md text-[17px] leading-snug text-white/80">{subtitle}</p> : null}
        </div>
        {aside}
      </div>
      {children ? <div className="mx-auto mt-5 max-w-2xl">{children}</div> : null}
    </section>
  );
}
