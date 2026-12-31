import { cardClass } from '@/components/styles';
import { useT } from '#language';

// The loading state of Today: placeholder cards in the same places as the real ones.
export function TodaySkeleton() {
  const t = useT();
  return (
    <div aria-busy="true" className="space-y-6">
      <span className="sr-only" role="status">
        {t('Loading your day')}
      </span>
      <div className="space-y-2">
        <div className="h-8 w-2/3 animate-pulse rounded-md bg-neutral-200" />
        <div className="h-4 w-1/2 animate-pulse rounded-md bg-neutral-200" />
      </div>
      {[0, 1, 2, 3].map((index) => (
        <div key={index} className={`${cardClass} h-44 animate-pulse bg-neutral-100`} />
      ))}
    </div>
  );
}
