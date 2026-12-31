import { EmptyState } from './ui/empty-state';
import { PageHeader } from './ui/page-header';
import { useT } from '#language';

// The page for a feature whose build phase has not run yet. It is real, so the navigation never leads to a missing route.
export function PlaceholderPage({ title, phase, description }: { title: string; phase: number; description: string }) {
  const t = useT();
  return (
    <div className="space-y-6">
      <PageHeader title={title} description={description} />
      <EmptyState
        title={t('Not built yet')}
        body={t('This page is part of build phase {0}. It will appear here when that phase is done.', phase)}
      />
    </div>
  );
}
