import { TabPlaceholder } from '@/components/clients/tab-placeholder';
import { requireCoach } from '@/lib/session';
import { getT } from '@/lib/language/server';

export default async function ScorecardPage() {
  const t = await getT();
  await requireCoach();
  return <TabPlaceholder title={t('Scorecard')} body={t('This page is part of build phase 5. It will appear here when that phase is done.')} />;
}
