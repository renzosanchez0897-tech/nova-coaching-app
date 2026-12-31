import { sectionTitleClass } from '@/components/styles';
import { EmptyState } from '@/components/ui/empty-state';
import { useT } from '#language';

// A profile tab whose build phase has not run yet. It keeps its route, so the tab bar never leads to a missing page.
export function TabPlaceholder({ title, body }: { title: string; body: string }) {
  const t = useT();
  return (
    <section className="space-y-3" aria-labelledby="placeholder-title">
      <h2 id="placeholder-title" className={sectionTitleClass}>
        {title}
      </h2>
      <EmptyState title={t('Not built yet')} body={body} />
    </section>
  );
}
