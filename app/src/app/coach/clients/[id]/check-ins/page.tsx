import { notFound } from 'next/navigation';
import { CheckInBadge } from '@/components/clients/check-in-badge';
import { CheckInCompare } from '@/components/clients/check-in-compare';
import { LocalTime } from '@/components/local-time';
import { cardClass, sectionTitleClass } from '@/components/styles';
import { EmptyState } from '@/components/ui/empty-state';
import { weightChange } from '@/lib/checkin';
import { buildCompareView, type CompareWeek } from '@/lib/checkin-compare';
import { isWeightUnit, type WeightUnit } from '@/lib/constants';
import { loadImportedHistory } from '@/lib/clients/imported-history';
import { clientSummary } from '@/lib/clients/workspace';
import { localIsoDate } from '@/lib/dates';
import { isUuid } from '@/lib/input';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { ImportedSections } from '../imported-sections';
import { getT } from '@/lib/language/server';

type CheckInRow = {
  id: string;
  week_start: string;
  weight: number;
  weight_unit: WeightUnit;
  energy: number;
  notes: string | null;
  submitted_at: string;
  updated_at: string;
};

// The check-ins of this client: the schedule, the weekly check-ins the app received, then the imported check-ins.
export default async function CheckInsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const t = await getT();
  const viewer = await requireCoach();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const query = await searchParams;

  const supabase = await createClient();
  const [summary, checkInsResult, history] = await Promise.all([
    clientSummary(supabase, id, localIsoDate()),
    supabase
      .from('check_ins')
      .select('id, week_start, weight, weight_unit, energy, notes, submitted_at, updated_at')
      .eq('client_id', id)
      .order('week_start', { ascending: false }),
    loadImportedHistory(supabase, id),
  ]);
  if (!summary) notFound();
  if (checkInsResult.error) throw checkInsResult.error;
  const checkIns = (checkInsResult.data ?? []) as CheckInRow[];
  const compareWeeks: CompareWeek[] = checkIns.flatMap((row) =>
    isWeightUnit(row.weight_unit)
      ? [{ weekStart: row.week_start, weight: Number(row.weight), unit: row.weight_unit, energy: row.energy, notes: row.notes }]
      : [],
  );
  const compareView = buildCompareView(
    compareWeeks,
    Array.isArray(query.from) ? query.from[0] : query.from,
    Array.isArray(query.to) ? query.to[0] : query.to,
  );

  return (
    <>
      <section className="space-y-3" aria-labelledby="schedule-title">
        <h2 id="schedule-title" className={sectionTitleClass}>
          {t('Schedule')}
        </h2>
        <div className={`${cardClass} flex flex-wrap items-center gap-3`}>
          <CheckInBadge state={summary.checkIn.state} />
          <p className="text-sm text-neutral-700">
            {summary.nextCheckInOn ? t('Next due {0}', summary.nextCheckInOn) : t('No check-in day and interval set for this client.')}
          </p>
        </div>
      </section>

      <section className="space-y-3" aria-labelledby="checkins-title">
        <h2 id="checkins-title" className={sectionTitleClass}>
          {t('Weekly check-ins')}
        </h2>
        {checkIns.length === 0 ? (
          <EmptyState title={t('No check-ins yet')} body={t('Weekly check-ins this client sends from the app show here, newest first.')} />
        ) : (
          <div className="overflow-x-auto rounded-lg border border-neutral-200 bg-white">
            <table className="w-full min-w-[32rem] text-left text-sm">
              <caption className="sr-only">{t('Check-ins, newest first')}</caption>
              <thead className="bg-neutral-50">
                <tr>
                  <th scope="col" className="px-3 py-2 font-medium">{t('Week of')}</th>
                  <th scope="col" className="px-3 py-2 font-medium">{t('Weight')}</th>
                  <th scope="col" className="px-3 py-2 font-medium">{t('Change')}</th>
                  <th scope="col" className="px-3 py-2 font-medium">{t('Energy')}</th>
                  <th scope="col" className="px-3 py-2 font-medium">{t('Notes')}</th>
                  <th scope="col" className="px-3 py-2 font-medium">{t('Submitted')}</th>
                  <th scope="col" className="px-3 py-2 font-medium">{t('Updated')}</th>
                </tr>
              </thead>
              <tbody>
                {checkIns.map((checkIn, index) => {
                  const previous = checkIns[index + 1];
                  const change = weightChange(
                    { weight: Number(checkIn.weight), unit: checkIn.weight_unit },
                    previous && isWeightUnit(previous.weight_unit)
                      ? { weight: Number(previous.weight), unit: previous.weight_unit }
                      : null,
                  );
                  return (
                    <tr key={checkIn.id} className="border-t border-neutral-200 align-top">
                      <td className="px-3 py-2">{checkIn.week_start}</td>
                      <td className="px-3 py-2">{`${checkIn.weight} ${checkIn.weight_unit}`}</td>
                      <td className="px-3 py-2">{change === null ? '-' : `${change > 0 ? '+' : ''}${change} ${checkIn.weight_unit}`}</td>
                      <td className="px-3 py-2">{checkIn.energy} / 5</td>
                      <td className="px-3 py-2">{checkIn.notes ?? '-'}</td>
                      <td className="px-3 py-2">
                        <LocalTime iso={checkIn.submitted_at} />
                      </td>
                      <td className="px-3 py-2">
                        <LocalTime iso={checkIn.updated_at} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <CheckInCompare clientId={id} weeks={checkIns.map((row) => row.week_start)} view={compareView} />

      <ImportedSections
        profile={history.profile}
        weight={history.weight}
        checkIns={history.checkIns}
        intakes={history.intakes}
        answers={history.answers}
        programs={history.programs}
        mealPlans={history.mealPlans}
        workouts={history.workouts}
        clientId={id}
        canUsePlans={viewer.isOwner}
        checkInPhotos={history.checkInPhotos}
        canUploadPhotos={viewer.isOwner}
        only={['checkIns']}
      />
    </>
  );
}
