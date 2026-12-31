import { notFound } from 'next/navigation';
import { PrintButton } from '@/components/clients/print-button';
import { CheckInBadge } from '@/components/clients/check-in-badge';
import { cardClass } from '@/components/styles';
import { latestCheckIns, type ClientExport } from '@/lib/clients/export';
import { clientSummary, loadGoals } from '@/lib/clients/workspace';
import { localIsoDate } from '@/lib/dates';
import { clientPhaseLabel, clientStatusLabel } from '@/lib/import/labels';
import { isUuid } from '@/lib/input';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { getT } from '@/lib/language/server';

// The client report: the overview, the last four check-ins, the assigned workouts and the goals, laid out to print or save
// as a PDF. The data comes from export_client, so opening the report writes the client_export audit row.
export default async function ClientReportPage({ params }: { params: Promise<{ id: string }> }) {
  const t = await getT();
  await requireCoach();
  const { id } = await params;
  if (!isUuid(id)) notFound();

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('export_client', { p_client_id: id });
  if (error) {
    if (error.message.includes('not_allowed')) notFound();
    throw error;
  }
  const exported = data as ClientExport;
  const [summary, goals] = await Promise.all([clientSummary(supabase, id, localIsoDate()), loadGoals(supabase, id)]);
  if (!summary) notFound();

  const recent = latestCheckIns(exported, 4);
  const { client, checkIn, checkInRate, nextCheckInOn, goals: goalCounts } = summary;

  return (
    <article className="space-y-6" aria-labelledby="report-title">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <p className="text-sm text-neutral-700">{t('Choose "Save as PDF" in the print dialog to keep a copy.')}</p>
        <PrintButton />
      </div>

      <header className="space-y-1">
        <h2 id="report-title" className="text-xl font-semibold text-neutral-900">
          {t('Client report: {0}', client.name)}
        </h2>
        <p className="text-sm text-neutral-700">
          {t(clientStatusLabel(client.status))}
          {clientPhaseLabel(client.phase) ? ` · ${t.maybe(clientPhaseLabel(client.phase))}` : null}
          {exported.client.contact_email ? ` · ${exported.client.contact_email}` : null}
        </p>
        <p className="text-sm text-neutral-700">{t('Made {0}', exported.exported_at.slice(0, 10))}</p>
      </header>

      <section className="space-y-2" aria-labelledby="report-overview">
        <h3 id="report-overview" className="font-semibold text-neutral-900">
          {t('Overview')}
        </h3>
        <div className={`${cardClass} grid gap-3 sm:grid-cols-2`}>
          <p className="text-sm">
            <span className="text-neutral-600">{t('Check-in:')} </span>
            <CheckInBadge state={checkIn.state} />
          </p>
          <p className="text-sm">
            <span className="text-neutral-600">{t('Next check-in:')} </span>
            {nextCheckInOn ?? t('No schedule')}
          </p>
          <p className="text-sm">
            <span className="text-neutral-600">{t('Check-ins, last 12 weeks:')} </span>
            {checkInRate ? t('{0} of {1}', checkInRate.submitted, checkInRate.expected) : t('No schedule')}
          </p>
          <p className="text-sm">
            <span className="text-neutral-600">{t('Goals:')} </span>
            {t('{0} open, {1} done', goalCounts.open, goalCounts.done)}
          </p>
        </div>
      </section>

      <section className="space-y-2" aria-labelledby="report-checkins">
        <h3 id="report-checkins" className="font-semibold text-neutral-900">
          {t('Last four check-ins')}
        </h3>
        {recent.length === 0 ? (
          <p className="text-sm text-neutral-700">{t('No check-ins yet.')}</p>
        ) : (
          <table className="w-full text-left text-sm">
            <caption className="sr-only">{t('The last four check-ins, newest first')}</caption>
            <thead>
              <tr className="border-b border-neutral-300">
                <th scope="col" className="py-2 pr-3 font-medium">{t('Week of')}</th>
                <th scope="col" className="py-2 pr-3 font-medium">{t('Weight')}</th>
                <th scope="col" className="py-2 pr-3 font-medium">{t('Energy')}</th>
                <th scope="col" className="py-2 font-medium">{t('Notes')}</th>
              </tr>
            </thead>
            <tbody>
              {recent.map((row) => (
                <tr key={row.week_start} className="border-b border-neutral-200 align-top">
                  <td className="py-2 pr-3">{row.week_start}</td>
                  <td className="py-2 pr-3">{`${row.weight} ${row.weight_unit}`}</td>
                  <td className="py-2 pr-3">{row.energy} / 5</td>
                  <td className="py-2">{row.notes ?? '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="space-y-2" aria-labelledby="report-workouts">
        <h3 id="report-workouts" className="font-semibold text-neutral-900">
          {t('Assigned workouts')}
        </h3>
        {exported.assignments.length === 0 ? (
          <p className="text-sm text-neutral-700">{t('No workouts assigned yet.')}</p>
        ) : (
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {exported.assignments.map((assignment) => (
              <li key={`${assignment.workout_name}-${assignment.assigned_on}`}>
                {t('{0}, assigned {1}', assignment.workout_name, assignment.assigned_on)}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-2" aria-labelledby="report-goals">
        <h3 id="report-goals" className="font-semibold text-neutral-900">
          {t('Goals')}
        </h3>
        {goals.length === 0 ? (
          <p className="text-sm text-neutral-700">{t('No goals yet.')}</p>
        ) : (
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {goals.map((goal) => (
              <li key={goal.id}>
                {goal.title} ({t(goal.status)}
                {goal.due_on ? t(', due {0}', goal.due_on) : ''})
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className="border-t border-neutral-200 pt-4 text-xs text-neutral-600">{t('Educational wellness tool, not medical advice.')}</p>
    </article>
  );
}
