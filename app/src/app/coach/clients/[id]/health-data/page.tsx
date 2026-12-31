import { notFound } from 'next/navigation';
import { LocalTime } from '@/components/local-time';
import { cardClass, sectionTitleClass } from '@/components/styles';
import { EmptyState } from '@/components/ui/empty-state';
import { isUuid } from '@/lib/input';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { getT } from '@/lib/language/server';

type MetricRow = {
  metric: string;
  measured_on: string;
  original_value: number | string;
  original_unit: string;
  created_at: string;
};

const METRIC_LABEL: Record<string, string> = {
  weight: 'Weight',
  body_fat: 'Body fat',
  waist: 'Waist',
  hips: 'Hips',
  chest: 'Chest',
  arm: 'Arm',
  thigh: 'Thigh',
};

const METRIC_ORDER = ['weight', 'body_fat', 'waist', 'hips', 'chest', 'arm', 'thigh'];
const READINGS_SHOWN = 10;

// Body measurements recorded for this client, newest first, grouped by measure. Read only: the measurements come from
// what the coach or the client has entered, and phone health sync is not part of this app yet.
export default async function HealthDataPage({ params }: { params: Promise<{ id: string }> }) {
  const t = await getT();
  await requireCoach();
  const { id } = await params;
  if (!isUuid(id)) notFound();

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('body_metrics')
    .select('metric, measured_on, original_value, original_unit, created_at')
    .eq('client_id', id)
    .order('measured_on', { ascending: false })
    .limit(500);
  if (error) throw error;
  const rows = (data ?? []) as MetricRow[];

  const groups = METRIC_ORDER.map((metric) => ({
    metric,
    rows: rows.filter((row) => row.metric === metric),
  })).filter((group) => group.rows.length > 0);

  return (
    <section className="space-y-4" aria-labelledby="health-title">
      <h2 id="health-title" className={sectionTitleClass}>
        {t('Body measurements')}
      </h2>
      {groups.length === 0 ? (
        <EmptyState title={t('No measurements yet')} body={t('Weight and body measurements recorded for this client show here.')} />
      ) : (
        groups.map((group) => (
          <div key={group.metric} className={`${cardClass} space-y-3`}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="font-semibold text-neutral-900">{t(METRIC_LABEL[group.metric])}</h3>
              <p className="text-sm text-neutral-700">
                {t('Latest: {0} {1} on {2}', Number(group.rows[0].original_value), group.rows[0].original_unit, group.rows[0].measured_on)}
              </p>
            </div>
            <ul className="divide-y divide-neutral-200 text-sm">
              {group.rows.slice(0, READINGS_SHOWN).map((row) => (
                <li key={`${row.metric}-${row.measured_on}`} className="flex flex-wrap justify-between gap-2 py-2">
                  <span>{row.measured_on}</span>
                  <span>
                    {Number(row.original_value)} {row.original_unit}
                  </span>
                  <span className="text-xs text-neutral-600">
                    {t('Recorded')} <LocalTime iso={row.created_at} />
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))
      )}
    </section>
  );
}
