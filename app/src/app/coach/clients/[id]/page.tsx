import Link from 'next/link';
import { notFound } from 'next/navigation';
import { CheckInBadge } from '@/components/clients/check-in-badge';
import { ExportDataButton } from '@/components/export-data-button';
import { LocalTime } from '@/components/local-time';
import { cardClass, sectionTitleClass } from '@/components/styles';
import { Card, StatCard } from '@/components/ui/card';
import { buttonBase, buttonVariants } from '@/components/ui/classes';
import { loadImportedHistory } from '@/lib/clients/imported-history';
import { clientTabHref } from '@/lib/clients/tabs';
import { clientSummary } from '@/lib/clients/workspace';
import { addDays, localIsoDate } from '@/lib/dates';
import { clientStatusLabel, clientPhaseLabel } from '@/lib/import/labels';
import { isUuid } from '@/lib/input';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { CardioBox, type CardioRow } from './cardio-box';
import { AnswerList } from '@/components/answer-list';
import { loadFormSubmissionLines, loadSubmissionLines } from '@/lib/coach-form-reads';
import { loadFixedDailyLogEntries } from '@/lib/coach-daily-log';
import { mergeDailyDays } from '@/lib/daily-habits';
import { DailyLogBox } from './daily-log-box';
import { DeleteClientForm } from './delete-client-form';
import { ImportedSections } from './imported-sections';
import { PhaseHistory, type PhaseMove } from './phase-history';
import { CheckInScheduleForm, DailyLogTrackersForm, ProfileForm, ProgramPhaseForm, StepGoalForm, TagsForm } from './profile-forms';
import { trackerList } from '@/lib/daily-log-trackers';
import { canSendMail } from '@/lib/mail';
import { RegenerateCodeForm } from './regenerate-code-form';
import { getT } from '@/lib/language/server';

// The overview: the numbers a coach reads first, then the imported profile, weight and intake, then the account actions.
export default async function ClientOverviewPage({ params }: { params: Promise<{ id: string }> }) {
  const t = await getT();
  const viewer = await requireCoach();
  const { id } = await params;
  if (!isUuid(id)) notFound();

  const supabase = await createClient();
  const today = localIsoDate();
  const [summary, account, latestResult, history, phasesResult, historyResult, cardioResult, dailyResult, fixedDailyResult] = await Promise.all([
    clientSummary(supabase, id, localIsoDate()),
    supabase.from('clients').select('status, join_code_expires_at, contact_email, daily_step_goal, daily_log_trackers').eq('id', id).maybeSingle(),
    supabase
      .from('check_ins')
      .select('week_start, weight, weight_unit, energy')
      .eq('client_id', id)
      .order('week_start', { ascending: false })
      .limit(1)
      .maybeSingle(),
    loadImportedHistory(supabase, id),
    supabase.from('phases').select('id, name').order('position'),
    supabase.from('phase_history').select('changed_at, note, from_phase_id, to_phase_id').eq('client_id', id).order('changed_at', { ascending: false }).limit(10),
    supabase
      .from('cardio_sessions')
      .select('id, name, kind, duration_minutes, intensity, assigned_on, completed_at')
      .eq('client_id', id)
      .order('assigned_on', { ascending: false })
      .limit(20),
    loadSubmissionLines(supabase, 'daily_habits', { clientId: id, fromDate: addDays(today, -13), limit: 14 }),
    loadFixedDailyLogEntries(supabase, id, addDays(today, -13), 14),
  ]);
  if (!summary) notFound();
  if (account.error) throw account.error;
  if (latestResult.error) throw latestResult.error;
  if (phasesResult.error) throw phasesResult.error;
  if (historyResult.error) throw historyResult.error;
  if (cardioResult.error) throw cardioResult.error;
  const cardioSessions = (cardioResult.data ?? []) as CardioRow[];
  // The days the client sent on the daily habits form, and the days saved in the fixed daily log, as one list.
  const dailyEntries = mergeDailyDays(dailyResult, fixedDailyResult, 14);
  // The welcome questions this client answered after the first sign-in, when the account has them.
  const intakeResult = await supabase.from('forms').select('id').eq('system_key', 'client_intake').maybeSingle();
  if (intakeResult.error) throw intakeResult.error;
  const intakeId = (intakeResult.data as { id: string } | null)?.id ?? null;
  const welcome = intakeId ? ((await loadFormSubmissionLines(supabase, intakeId, { limit: 1, clientId: id }))[0] ?? null) : null;
  const phases = (phasesResult.data ?? []) as { id: string; name: string }[];
  const phaseNames = new Map(phases.map((phase) => [phase.id, phase.name]));
  const moves = (historyResult.data ?? []) as PhaseMove[];
  const latest = latestResult.data as { weight: number; weight_unit: string; energy: number } | null;
  // The app's own check-in first; a client who came from the old system has only imported weight measurements.
  const importedWeight = history.weight && history.weight.series.length > 0 ? history.weight.series[history.weight.series.length - 1] : null;
  const latestWeight = latest
    ? `${latest.weight} ${latest.weight_unit}`
    : importedWeight && history.weight
      ? `${importedWeight.value} ${history.weight.unit}`
      : t('None yet');

  const { client, checkIn, checkInRate, nextCheckInOn, lastCheckIn, streakWeeks, goals } = summary;
  const accountRow = account.data as { join_code_expires_at: string | null; contact_email: string | null; daily_step_goal: number; daily_log_trackers: string[] | null } | null;
  const joinCodeExpiresOn = accountRow?.join_code_expires_at ?? null;

  return (
    <>
      <div className="flex flex-wrap gap-2 print:hidden">
        <Link href={clientTabHref(id, 'notes')} className={`${buttonBase} ${buttonVariants.secondary}`}>
          {t('Notes')}
        </Link>
      </div>

      <section className="space-y-3" aria-labelledby="summary-title">
        <h2 id="summary-title" className={sectionTitleClass}>
          {t('Summary')}
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Card>
            <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted">{t('Check-in')}</p>
            <div className="mt-2">
              <CheckInBadge state={checkIn.state} />
            </div>
            <p className="mt-2 text-sm text-muted">
              {checkIn.state === 'off' ? t('Check-ins are off') : nextCheckInOn ? t('Next due {0}', nextCheckInOn) : checkIn.state === 'not_scheduled' ? t('No schedule set') : t('Waiting for the first check-in')}
            </p>
          </Card>
          <StatCard label={t('Last check-in')} value={lastCheckIn ?? 'None yet'} trend={checkInRate ? 'Latest week on record' : undefined} />
          <StatCard
            label={t('Latest weight')}
            value={latestWeight}
            trend={latest ? `Energy ${latest.energy} of 5` : undefined}
          />
          <StatCard
            label={t('Check-in rate')}
            value={checkInRate ? `${checkInRate.submitted} of ${checkInRate.expected}` : 'No schedule'}
            trend={checkInRate ? 'Weeks with a check-in, last 12 weeks' : undefined}
          />
          <StatCard label={t('Goals')} value={`${goals.open} open`} trend={`${goals.done} done`} />
          <StatCard
            label={t('Status')}
            value={clientStatusLabel(client.status)}
            trend={clientPhaseLabel(client.phase) ?? undefined}
          />
          <StatCard label={t('Program phase')} value={client.program_phase_name ?? 'No phase'} />
          <StatCard
            label={t('Joined')}
            value={client.joined_at ? <LocalTime iso={client.joined_at} /> : 'Not joined yet'}
          />
        </div>
      </section>

      <section className="space-y-3" aria-labelledby="welcome-title">
        <h2 id="welcome-title" className={sectionTitleClass}>
          {t('Welcome questions')}
        </h2>
        {welcome ? (
          <div className={`${cardClass} space-y-2`}>
            <p className="text-sm text-neutral-700">
              {t('Answered')} <LocalTime iso={welcome.submittedAt} />
            </p>
            {welcome.answers.length === 0 ? <p className="text-neutral-700">{t('No answers were written.')}</p> : null}
            <AnswerList answers={welcome.answers} />
          </div>
        ) : (
          <p className="text-neutral-700">{t('Not answered yet. The welcome questions show here once the client sends them after the first sign-in.')}</p>
        )}
      </section>

      <section className="space-y-3" aria-labelledby="details-title">
        <h2 id="details-title" className={sectionTitleClass}>
          {t('Details')}
        </h2>
        {/* Keyed on the saved values, so each form shows what was saved after a change. */}
        <ProfileForm
          key={`${client.name}|${accountRow?.contact_email ?? ''}`}
          clientId={id}
          name={client.name}
          email={accountRow?.contact_email ?? null}
          invited={client.status === 'invited'}
        />
        <StepGoalForm key={`goal-${accountRow?.daily_step_goal ?? 10000}`} clientId={id} goal={accountRow?.daily_step_goal ?? 10000} />
        <CheckInScheduleForm
          key={`checkins-${client.checkins_enabled}-${client.checkin_day}-${client.checkin_every_weeks}-${client.checkins_start_on}`}
          clientId={id}
          enabled={client.checkins_enabled}
          day={client.checkin_day}
          everyWeeks={client.checkin_every_weeks}
          startOn={client.checkins_start_on}
        />
        <DailyLogTrackersForm key={`trackers-${(accountRow?.daily_log_trackers ?? []).join('|')}`} clientId={id} trackers={trackerList(accountRow?.daily_log_trackers)} />
        <div className="grid gap-4 lg:grid-cols-2">
          <TagsForm key={client.tags.join('|')} clientId={id} tags={client.tags} />
          <ProgramPhaseForm key={client.program_phase_id ?? 'none'} clientId={id} phases={phases} currentId={client.program_phase_id} />
        </div>
        <PhaseHistory moves={moves} names={phaseNames} />
      </section>

      <section className="space-y-3" aria-labelledby="scorecard-title">
        <h2 id="scorecard-title" className={sectionTitleClass}>
          {t('Scorecard and streak')}
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Card>
            <p className="text-sm text-muted">{t('The scorecard summary appears here in build phase 5.')}</p>
          </Card>
          <StatCard
            label={t('Check-in streak')}
            value={streakWeeks > 0 ? `${streakWeeks} week${streakWeeks === 1 ? '' : 's'}` : 'No streak yet'}
            trend={client.checkins_enabled ? 'Check-ins in a row, at the client’s schedule' : 'Check-ins are off'}
          />
        </div>
      </section>

      <CardioBox clientId={id} sessions={cardioSessions} today={localIsoDate()} />

      <DailyLogBox entries={dailyEntries} />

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
        only={['profile', 'weight', 'intake']}
      />

      {client.status === 'invited' ? (
        <section className="space-y-3" aria-labelledby="code-title">
          <h2 id="code-title" className={sectionTitleClass}>
            {t('Join code')}
          </h2>
          <div className={`${cardClass} space-y-3`}>
            <p className="text-sm text-neutral-700">
              {joinCodeExpiresOn
                ? t('The current code expires on {0}. A new code replaces it.', joinCodeExpiresOn.slice(0, 10))
                : t('This client has no join code. Make one below.')}
            </p>
            <RegenerateCodeForm clientId={client.id} email={accountRow?.contact_email ?? null} canEmail={canSendMail()} />
          </div>
        </section>
      ) : null}

      <section className="space-y-3" aria-labelledby="export-title">
        <h2 id="export-title" className={sectionTitleClass}>
          {t('Export data')}
        </h2>
        <div className={`${cardClass} space-y-3`}>
          <p className="text-sm text-neutral-700">
            {t("Download this client's profile, assigned workouts, logged sets, check-ins, supplement and habit assignments with their logged days, and consent records as a JSON file.")}
          </p>
          <ExportDataButton clientId={client.id} />
        </div>
      </section>

      <section className="space-y-3" aria-labelledby="delete-title">
        <h2 id="delete-title" className={sectionTitleClass}>
          {t('Delete client')}
        </h2>
        <div className={`${cardClass} space-y-3`}>
          <p className="text-sm text-neutral-700">
            {t("This removes the client and their assigned workouts, logged sets, check-ins, supplement and habit assignments with their logged days, and consent records. The supplement and habit library stays. It cannot be undone. The audit log keeps a record that the deletion happened, with no health values. The client's sign-in is not removed by this step.")}
          </p>
          <DeleteClientForm clientId={client.id} clientName={client.name} />
        </div>
      </section>
    </>
  );
}
