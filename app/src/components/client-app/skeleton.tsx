import { useT } from '#language';
// The loading state of a tab: the hero, then grey blocks shaped like the cards that will fill them. No spinner.
export function TabSkeleton({ cards = [176, 220, 150, 300] }: { cards?: number[] }) {
  const t = useT();
  return (
    <>
      <div className="client-hero relative mx-[calc(50%-50vw)] px-4 pb-24 pt-24" aria-busy="true">
        <span className="sr-only" role="status">
          {t('Loading')}
        </span>
        <div className="mx-auto max-w-2xl space-y-3">
          <div className="h-3 w-48 animate-pulse rounded-full bg-white/25" />
          <div className="h-9 w-64 animate-pulse rounded-xl bg-white/25" />
          <div className="h-4 w-56 animate-pulse rounded-full bg-white/20" />
        </div>
      </div>
      {cards.map((height, index) => (
        <div
          key={index}
          className={`client-card animate-pulse ${index === 0 ? 'relative z-10 !-mt-28' : ''}`}
          style={{ height }}
        />
      ))}
    </>
  );
}
