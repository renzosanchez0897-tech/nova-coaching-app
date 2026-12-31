import Link from 'next/link';
import { LocalTime } from '@/components/local-time';
import { cardClass, linkClass, sectionTitleClass } from '@/components/styles';
import { readinessModel, type ReadinessModel, type ReadinessRows } from '@/lib/readiness';
import { readSection, SECTION_UNAVAILABLE } from '@/lib/section-read';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { ReadinessForm } from './readiness-form';
import { getT } from '@/lib/language/server';
import { useT } from '#language';

// Readiness: the checklist before clients get access, each client's readiness, and the switch-over. Coaches see all of
// it; only the owner can change the settings. If any read fails, the page says so and shows no partial answer.

// The tables whose imported rows count toward "history imported".
const IMPORTED_TABLES = ['imported_submissions', 'body_metrics', 'programs', 'meal_plans'] as const;

const yesNo = (value: boolean) => (value ? 'Yes' : 'No');

function ChecklistSection({ model }: { model: ReadinessModel }) {
  const t = useT();
  return (
    <section className="space-y-3" aria-labelledby="checklist-title">
      <h2 id="checklist-title" className={sectionTitleClass}>
        {t('Ready for clients')}
      </h2>
      <p className="text-neutral-800">
        {model.ready
          ? t('Everything required is done.')
          : t('Not ready yet. Finish the items marked not done before any client gets access.')}
      </p>
      <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200 bg-white">
        {model.checklist.map((item) => (
          <li key={item.key} className="flex items-start justify-between gap-4 px-4 py-3">
            <span className="text-neutral-900">
              {t(item.label)}
              {item.optional ? <span className="text-neutral-700"> {t('(optional)')}</span> : null}
            </span>
            <span className="shrink-0 text-sm font-medium text-neutral-900">{item.done ? t('Done') : t('Not done')}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ClientsSection({ model }: { model: ReadinessModel }) {
  const t = useT();
  return (
    <section className="space-y-3" aria-labelledby="clients-readiness-title">
      <h2 id="clients-readiness-title" className={sectionTitleClass}>
        {t('Clients')}
      </h2>
      {model.clients.length === 0 ? (
        <p className="text-neutral-700">{t('No clients yet.')}</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-neutral-200 bg-white">
          <table className="w-full min-w-[40rem] text-left text-sm">
            <caption className="sr-only">{t('Readiness of each client')}</caption>
            <thead className="bg-neutral-50">
              <tr>
                <th scope="col" className="px-3 py-2 font-medium">{t('Client')}</th>
                <th scope="col" className="px-3 py-2 font-medium">{t('Details complete')}</th>
                <th scope="col" className="px-3 py-2 font-medium">{t('Check-in day set')}</th>
                <th scope="col" className="px-3 py-2 font-medium">{t('History imported')}</th>
                <th scope="col" className="px-3 py-2 font-medium">{t('Plans live')}</th>
              </tr>
            </thead>
            <tbody>
              {model.clients.map((client) => (
                <tr key={client.id} className="border-t border-neutral-200">
                  <td className="px-3 py-2">
                    <Link href={`/coach/clients/${client.id}`} className={linkClass}>
                      {client.name}
                    </Link>
                  </td>
                  <td className="px-3 py-2">{t(yesNo(client.readiness.detailsComplete))}</td>
                  <td className="px-3 py-2">{t(yesNo(client.readiness.checkInDaySet))}</td>
                  <td className="px-3 py-2">{t(yesNo(client.readiness.historyImported))}</td>
                  <td className="px-3 py-2">{t(yesNo(client.readiness.plansLive))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function SwitchOverSection({ model }: { model: ReadinessModel }) {
  const t = useT();
  return (
    <section className="space-y-3" aria-labelledby="switch-over-title">
      <h2 id="switch-over-title" className={sectionTitleClass}>
        {t('Switch-over')}
      </h2>
      <p className="text-neutral-800">
        {t('{0} of {1} clients have joined. {2} have sent a first check-in in the app.', model.joinedCount, model.clientCount, model.checkedInCount)}
      </p>
      {model.clients.length === 0 ? null : (
        <div className="overflow-x-auto rounded-lg border border-neutral-200 bg-white">
          <table className="w-full min-w-[32rem] text-left text-sm">
            <caption className="sr-only">{t('Who has joined, and who has checked in in the app')}</caption>
            <thead className="bg-neutral-50">
              <tr>
                <th scope="col" className="px-3 py-2 font-medium">{t('Client')}</th>
                <th scope="col" className="px-3 py-2 font-medium">{t('Joined')}</th>
                <th scope="col" className="px-3 py-2 font-medium">{t('First check-in in the app')}</th>
              </tr>
            </thead>
            <tbody>
              {model.clients.map((client) => (
                <tr key={client.id} className="border-t border-neutral-200">
                  <td className="px-3 py-2">{client.name}</td>
                  <td className="px-3 py-2">
                    {client.switchOver.joined ? (
                      <>
                        {t('Yes')}
                        {client.switchOver.joinedAt ? (
                          <>
                            {' · '}
                            <LocalTime iso={client.switchOver.joinedAt} />
                          </>
                        ) : null}
                      </>
                    ) : (
                      t('Not yet')
                    )}
                  </td>
                  <td className="px-3 py-2">
                    {client.switchOver.firstCheckInAt ? <LocalTime iso={client.switchOver.firstCheckInAt} /> : t('Not yet')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export default async function ReadinessPage() {
  const t = await getT();
  const viewer = await requireCoach();
  const supabase = await createClient();

  const [formsResult, questionsResult, settingsResult, clientsResult, assignmentsResult, nutritionResult, checkInsResult] =
    await Promise.all([
      supabase.from('forms').select('id, type').eq('status', 'active'),
      supabase.from('form_questions').select('form_id'),
      supabase.from('account_settings').select('app_name, welcome_message, intake_decision'),
      supabase
        .from('clients')
        .select('id, name, status, joined_at, birth_date, needs_dob, start_date, goal, checkin_day')
        .order('name'),
      supabase.from('assignments').select('client_id'),
      supabase.from('nutrition_plans').select('client_id').is('ended_at', null),
      supabase.from('check_ins').select('client_id, submitted_at'),
    ]);
  const importedResults = await Promise.all(
    IMPORTED_TABLES.map((table) => supabase.from(table).select('client_id').not('import_batch_id', 'is', null)),
  );

  const forms = readSection<{ id: string; type: string }>(formsResult);
  const questions = readSection<{ form_id: string }>(questionsResult);
  const settings = readSection<{ app_name: string | null; welcome_message: string | null; intake_decision: string | null }>(settingsResult);
  const clients = readSection<ReadinessRows['clients'][number]>(clientsResult);
  const assignments = readSection<{ client_id: string }>(assignmentsResult);
  const nutrition = readSection<{ client_id: string }>(nutritionResult);
  const checkIns = readSection<{ client_id: string; submitted_at: string }>(checkInsResult);
  const importedReads = importedResults.map((result) => readSection<{ client_id: string }>(result));

  const reads = [forms, questions, settings, clients, assignments, nutrition, checkIns, ...importedReads];
  const everyRead = reads.every((read) => read.ok);
  const savedSettings = settings.ok ? (settings.rows[0] ?? null) : null;

  const model =
    everyRead && forms.ok && questions.ok && settings.ok && clients.ok && assignments.ok && nutrition.ok && checkIns.ok
      ? readinessModel({
          forms: forms.rows,
          questions: questions.rows,
          settings: savedSettings,
          clients: clients.rows,
          imported: importedReads.flatMap((read) => (read.ok ? read.rows : [])),
          assignments: assignments.rows,
          nutritionPlans: nutrition.rows,
          checkIns: checkIns.rows,
        })
      : null;

  return (
    <>
      <h1 className="text-2xl font-semibold text-neutral-900">{t('Readiness')}</h1>

      {model === null ? (
        <p className="text-neutral-700">{t(SECTION_UNAVAILABLE)}</p>
      ) : (
        <>
          <ChecklistSection model={model} />

          <section className="space-y-3" aria-labelledby="settings-title">
            <h2 id="settings-title" className={sectionTitleClass}>
              {t('Settings')}
            </h2>
            {viewer.isOwner ? (
              <ReadinessForm
                appName={savedSettings?.app_name ?? ''}
                welcomeMessage={savedSettings?.welcome_message ?? ''}
                intakeDecision={savedSettings?.intake_decision ?? ''}
              />
            ) : (
              <div className={`${cardClass} space-y-2`}>
                <p className="text-neutral-800">{t('App name: {0}', savedSettings?.app_name ?? t('Not set'))}</p>
                <p className="whitespace-pre-wrap text-neutral-800">{t('Welcome message: {0}', savedSettings?.welcome_message ?? t('Not set'))}</p>
                <p className="text-sm text-neutral-700">{t('Only the owner can change these settings.')}</p>
              </div>
            )}
          </section>

          <ClientsSection model={model} />
          <SwitchOverSection model={model} />
        </>
      )}
    </>
  );
}
