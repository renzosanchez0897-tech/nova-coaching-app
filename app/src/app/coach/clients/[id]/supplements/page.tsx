import { notFound } from 'next/navigation';
import { endSupplementAssignment } from '@/app/_actions/supplements';
import { LocalDateRedirect } from '@/components/local-date-redirect';
import { cardClass, sectionTitleClass } from '@/components/styles';
import { addDays, isIsoDate } from '@/lib/dates';
import { isUuid } from '@/lib/input';
import { summaryCell, summaryDays, SUMMARY_DAYS } from '@/lib/log-summary';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { AssignSupplementForm, type SupplementChoice } from '../assign-supplement-form';
import { EndAssignmentForm } from '../end-assignment-form';
import { getT } from '@/lib/language/server';

type SupplementAssignmentRow = {
  id: string;
  dose: string;
  timing: string | null;
  starts_on: string;
  ends_on: string | null;
  supplements: { name: string } | null;
};

type HabitAssignmentRow = { id: string; starts_on: string; ends_on: string | null; habits: { name: string } | null };

type SummaryItem = { id: string; label: string; kind: 'supplement' | 'habit'; startsOn: string; endsOn: string | null };

// The supplements of this client, the form to assign one, and the logs of the last 14 days for supplements and habits.
export default async function SupplementsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ date?: string }>;
}) {
  const t = await getT();
  await requireCoach();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  // The logs summary ends on the coach's device date. The server cannot know it, so a missing date redirects.
  const { date } = await searchParams;
  const logDate = date && isIsoDate(date) ? date : null;

  const supabase = await createClient();
  const [supplementAssignmentsResult, supplementLibraryResult, habitAssignmentsResult] = await Promise.all([
    supabase
      .from('supplement_assignments')
      .select('id, dose, timing, starts_on, ends_on, supplements(name)')
      .eq('client_id', id)
      .order('starts_on', { ascending: false }),
    supabase.from('supplements').select('id, name, default_dose').order('name'),
    supabase
      .from('habit_assignments')
      .select('id, starts_on, ends_on, habits(name)')
      .eq('client_id', id)
      .order('starts_on', { ascending: false }),
  ]);
  if (supplementAssignmentsResult.error) throw supplementAssignmentsResult.error;
  if (supplementLibraryResult.error) throw supplementLibraryResult.error;
  if (habitAssignmentsResult.error) throw habitAssignmentsResult.error;
  const supplementAssignments = (supplementAssignmentsResult.data ?? []) as unknown as SupplementAssignmentRow[];
  const supplementChoices = (supplementLibraryResult.data ?? []) as SupplementChoice[];
  const habitAssignments = (habitAssignmentsResult.data ?? []) as unknown as HabitAssignmentRow[];

  // The logs summary. The coach reads the client's logs through the existing RLS.
  let summaryItems: SummaryItem[] = [];
  let summaryDaysList: string[] = [];
  const summaryLogs = new Map<string, boolean>();
  if (logDate) {
    const windowStart = addDays(logDate, -(SUMMARY_DAYS - 1));
    const [supplementLogsResult, habitLogsResult] = await Promise.all([
      supabase
        .from('supplement_logs')
        .select('assignment_id, log_date, taken')
        .eq('client_id', id)
        .gte('log_date', windowStart)
        .lte('log_date', logDate),
      supabase
        .from('habit_logs')
        .select('assignment_id, log_date, done')
        .eq('client_id', id)
        .gte('log_date', windowStart)
        .lte('log_date', logDate),
    ]);
    if (supplementLogsResult.error) throw supplementLogsResult.error;
    if (habitLogsResult.error) throw habitLogsResult.error;
    for (const log of (supplementLogsResult.data ?? []) as { assignment_id: string; log_date: string; taken: boolean }[]) {
      summaryLogs.set(`${log.assignment_id}|${log.log_date}`, log.taken);
    }
    for (const log of (habitLogsResult.data ?? []) as { assignment_id: string; log_date: string; done: boolean }[]) {
      summaryLogs.set(`${log.assignment_id}|${log.log_date}`, log.done);
    }
    const overlapsWindow = (startsOn: string, endsOn: string | null) => startsOn <= logDate && (endsOn === null || endsOn >= windowStart);
    summaryItems = [
      ...supplementAssignments
        .filter((row) => overlapsWindow(row.starts_on, row.ends_on))
        .map((row) => ({
          id: row.id,
          label: row.supplements?.name ?? t('Supplement'),
          kind: 'supplement' as const,
          startsOn: row.starts_on,
          endsOn: row.ends_on,
        })),
      ...habitAssignments
        .filter((row) => overlapsWindow(row.starts_on, row.ends_on))
        .map((row) => ({
          id: row.id,
          label: row.habits?.name ?? t('Habit'),
          kind: 'habit' as const,
          startsOn: row.starts_on,
          endsOn: row.ends_on,
        })),
    ];
    summaryDaysList = summaryDays(logDate);
  }

  return (
    <>
      <section className="space-y-3" aria-labelledby="assign-supplement-title">
        <h2 id="assign-supplement-title" className={sectionTitleClass}>
          {t('Assign a supplement')}
        </h2>
        <p className="text-sm text-neutral-700">{t('Educational wellness tool, not medical advice.')}</p>
        <div className={cardClass}>
          <AssignSupplementForm clientId={id} supplements={supplementChoices} />
        </div>
        <h3 className="pt-2 font-medium text-neutral-900">{t('Assigned supplements')}</h3>
        {supplementAssignments.length === 0 ? (
          <p className="text-neutral-700">{t('No supplements assigned yet.')}</p>
        ) : (
          <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200 bg-white">
            {supplementAssignments.map((row) => (
              <li key={row.id} className="space-y-3 px-4 py-3">
                <div>
                  <p className="font-medium text-neutral-900">{row.supplements?.name ?? t('Supplement')}</p>
                  <p className="text-sm text-neutral-700">{[row.dose, row.timing].filter(Boolean).join(' · ')}</p>
                  <p className="text-sm text-neutral-700">
                    {t('From {0}{1}', row.starts_on, row.ends_on ? t(' to {0}', row.ends_on) : t(', open-ended'))}
                  </p>
                </div>
                <EndAssignmentForm
                  action={endSupplementAssignment}
                  assignmentId={row.id}
                  clientId={id}
                  startsOn={row.starts_on}
                  endsOn={row.ends_on}
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3" aria-labelledby="logs-summary-title">
        <h2 id="logs-summary-title" className={sectionTitleClass}>
          {t('Supplement and habit logs, last 14 days')}
        </h2>
        <p className="text-sm text-neutral-700">{t('Educational wellness tool, not medical advice.')}</p>
        {logDate === null ? (
          <LocalDateRedirect path={`/coach/clients/${id}/supplements`} />
        ) : summaryItems.length === 0 ? (
          <p className="text-neutral-700">{t('Nothing assigned in these 14 days.')}</p>
        ) : (
          <>
            <p className="text-sm text-neutral-700">{t('Up to {0}, newest first. A dash means the item was not assigned that day.', logDate)}</p>
            <div className="overflow-x-auto rounded-lg border border-neutral-200 bg-white">
              <table className="w-full min-w-[32rem] text-left text-sm">
                <caption className="sr-only">{t('Supplement and habit logs for the last 14 days, newest first')}</caption>
                <thead className="bg-neutral-50">
                  <tr>
                    <th scope="col" className="px-3 py-2 font-medium">{t('Day')}</th>
                    {summaryItems.map((item) => (
                      <th scope="col" key={item.id} className="px-3 py-2 font-medium">
                        {t(item.label)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {summaryDaysList.map((day) => (
                    <tr key={day} className="border-t border-neutral-200">
                      <th scope="row" className="px-3 py-2 font-normal">
                        {day}
                      </th>
                      {summaryItems.map((item) => (
                        <td key={item.id} className="px-3 py-2">
                          {t(summaryCell(item, day, summaryLogs.get(`${item.id}|${day}`), item.kind === 'supplement' ? 'Taken' : 'Done'))}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </>
  );
}
