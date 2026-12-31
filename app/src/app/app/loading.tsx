import { cardClass } from '@/components/styles';
import { useT } from '#language';

// Shown at once when a client opens a tab, while the page's data loads, instead of the old page staying on screen with no
// sign that anything is happening. Today has its own, shaped like its cards.
export default function Loading() {
  const t = useT();
  return (
    <div aria-busy="true" className="space-y-6">
      <span className="sr-only" role="status">
        {t('Loading')}
      </span>
      <div className="h-8 w-1/2 animate-pulse rounded-md bg-neutral-200" />
      {[0, 1, 2].map((index) => (
        <div key={index} className={`${cardClass} h-36 animate-pulse bg-neutral-100`} />
      ))}
    </div>
  );
}
