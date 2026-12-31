import { LineChart } from '@/components/line-chart';
import { cardClass, sectionTitleClass } from '@/components/styles';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader } from '@/components/ui/page-header';
import { loadMyProgress } from '@/lib/client-progress';
import { weightForDisplay } from '@/lib/client-settings';
import { isWeightUnit, type WeightUnit } from '@/lib/constants';
import { requireClient } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { ProgressPhotos, type PhotoWeek } from './progress-photos';
import { getT } from '@/lib/language/server';

// The client's progress: weight and energy over the weekly check-ins, and the photos side by side. Only the client's own
// check-ins are read.
export default async function ProgressPage() {
  const t = await getT();
  const viewer = await requireClient();
  const supabase = await createClient();
  const [weeks, prefsResult] = await Promise.all([
    loadMyProgress(supabase),
    supabase.from('client_preferences').select('weight_unit').eq('client_id', viewer.clientId).maybeSingle(),
  ]);
  if (prefsResult.error) throw prefsResult.error;
  const unit: WeightUnit = prefsResult.data && isWeightUnit(prefsResult.data.weight_unit) ? prefsResult.data.weight_unit : 'lb';

  if (weeks.length === 0) {
    return (
      <div className="space-y-6">
        <PageHeader title={t('Progress')} description={t('Your weekly check-ins, week by week.')} />
        <EmptyState title={t('Nothing yet')} body={t('Your weight, energy and photos show here once you have sent a weekly check-in.')} />
      </div>
    );
  }

  const weights = weeks
    .filter((week) => week.weightKg !== null)
    .map((week) => ({ date: week.date, value: weightForDisplay(week.weightKg as number, unit) }));
  const energy = weeks.filter((week) => week.energy !== null).map((week) => ({ date: week.date, value: week.energy as number }));
  const photoWeeks: PhotoWeek[] = weeks
    .filter((week) => week.media.some((item) => item.kind === 'photo'))
    .map((week) => ({ date: week.date, media: week.media }));

  return (
    <div className="space-y-6">
      <PageHeader title={t('Progress')} description={t('Your weekly check-ins, week by week.')} />
      <LineChart title={t('Weight')} unit={unit} points={weights} decimals={1} />
      <LineChart title={t('Energy')} unit={t('of 5')} points={energy} decimals={0} />
      <section className={`${cardClass} space-y-3`} aria-labelledby="photos-title">
        <h2 id="photos-title" className={sectionTitleClass}>
          {t('Photos side by side')}
        </h2>
        <ProgressPhotos weeks={photoWeeks} />
      </section>
      <p className="text-sm text-neutral-600">{t('Educational wellness tool, not medical advice.')}</p>
    </div>
  );
}
