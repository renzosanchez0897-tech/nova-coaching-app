import { ExportDataButton } from '@/components/export-data-button';
import { LocalTime } from '@/components/local-time';
import { cardClass, sectionTitleClass } from '@/components/styles';
import { CONSENT_PURPOSES, type ConsentPurpose } from '@/lib/client-settings';
import { CONSENT_VERSION, type ConsentPurposeState } from '@/lib/consent';
import { isAdult } from '@/lib/age';
import { localIsoDate } from '@/lib/dates';
import { requireClient } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { ConsentForm } from './consent-form';
import { PrivacyRequestForm } from './request-form';
import { PurposeCard } from './purpose-card';
import { getT } from '@/lib/language/server';

// The draft wording for each purpose. None of it is approved yet; it stays marked as a draft until the owner approves it.
const PURPOSE_TEXT: Record<ConsentPurpose, { label: string; description: string }> = {
  ai: { label: 'AI assistance', description: '[Draft wording, not approved.] Processing by named AI providers for summaries and drafts.' },
  health_sync: { label: 'Health-app and wearable sync', description: '[Draft wording, not approved.] Syncing data from a health app or wearable.' },
  recording: { label: 'Session recording and transcription', description: '[Draft wording, not approved.] Recording a session and transcribing it.' },
  marketing: { label: 'Marketing messages', description: '[Draft wording, not approved.] Messages about offers from your coach.' },
  sharing: { label: 'Additional sharing', description: '[Draft wording, not approved.] Sharing with a named recipient for a stated purpose.' },
};

const REQUEST_KIND_LABEL: Record<string, string> = {
  access: 'Access',
  correction: 'Correction',
  export: 'Export',
  deletion: 'Account deletion',
  withdrawal: 'Withdrawal',
};

export default async function PrivacyPage() {
  const t = await getT();
  const viewer = await requireClient();
  const supabase = await createClient();
  const [consentResult, eventsResult, requestsResult, clientResult] = await Promise.all([
    supabase.from('consent_records').select('version, accepted_at').eq('client_id', viewer.clientId).order('accepted_at', { ascending: false }).limit(1),
    supabase.from('purpose_consent_events').select('purpose, action, created_at').eq('client_id', viewer.clientId).order('created_at', { ascending: false }),
    supabase.from('privacy_requests').select('id, kind, status, created_at').eq('client_id', viewer.clientId).order('created_at', { ascending: false }),
    supabase.from('clients').select('birth_date').eq('id', viewer.clientId).single(),
  ]);
  if (consentResult.error) throw consentResult.error;
  if (eventsResult.error) throw eventsResult.error;
  if (requestsResult.error) throw requestsResult.error;
  if (clientResult.error) throw clientResult.error;

  const latest = (consentResult.data ?? [])[0] as { version: string; accepted_at: string } | undefined;
  const acceptedCurrent = latest?.version === CONSENT_VERSION;
  const adult = isAdult((clientResult.data as { birth_date: string | null }).birth_date, localIsoDate());

  // The events come newest first, so the first one for a purpose is its current state.
  const current = new Map<ConsentPurpose, { state: ConsentPurposeState; changedAt: string }>();
  for (const event of (eventsResult.data ?? []) as { purpose: ConsentPurpose; action: 'granted' | 'withdrawn'; created_at: string }[]) {
    if (!current.has(event.purpose)) current.set(event.purpose, { state: event.action, changedAt: event.created_at });
  }
  const requests = (requestsResult.data ?? []) as { id: string; kind: string; status: string; created_at: string }[];

  return (
    <>
      <section className="space-y-3" aria-labelledby="privacy-text-title">
        <h1 id="privacy-text-title" className="text-2xl font-semibold">
          {t('Privacy')}
        </h1>
        <div className={`${cardClass} space-y-2`}>
          <p className="font-semibold text-red-800">{t('DRAFT. NOT APPROVED.')}</p>
          <p className="text-sm text-neutral-800">
            {t('[Placeholder. The privacy text goes here once it is approved. This is not a privacy policy.]')}
          </p>
        </div>
      </section>

      <section className="space-y-3" aria-labelledby="backups-title">
        <h2 id="backups-title" className={sectionTitleClass}>
          {t('Backups')}
        </h2>
        <div className={`${cardClass} space-y-2`}>
          <p className="font-semibold text-red-800">{t('DRAFT. NOT APPROVED.')}</p>
          <p className="text-sm text-neutral-800">
            {t('[Placeholder. The backup retention note goes here. Deleted data may remain in backups for a period that is still to be set.]')}
          </p>
        </div>
      </section>

      <section className="space-y-3" aria-labelledby="consent-title">
        <h2 id="consent-title" className={sectionTitleClass}>
          {t('Your consent')}
        </h2>
        <div className={`${cardClass} space-y-3`}>
          {acceptedCurrent && latest ? (
            <p className="text-sm text-neutral-800">
              {t('You accepted version')} <span className="font-mono">{latest.version}</span> {t('on')} <LocalTime iso={latest.accepted_at} />.
            </p>
          ) : (
            <p className="text-sm text-neutral-800">{t('You have not accepted this version of the privacy text yet.')}</p>
          )}
          {acceptedCurrent ? null : <ConsentForm />}
        </div>
      </section>

      <section className="space-y-3" aria-labelledby="purposes-title">
        <h2 id="purposes-title" className={sectionTitleClass}>
          {t('Permissions')}
        </h2>
        <p className="text-sm text-neutral-800">{t('Each one is separate. Withdrawing stops future use; it does not erase what was already used.')}</p>
        {CONSENT_PURPOSES.map((purpose) => {
          const now = current.get(purpose);
          return (
            <PurposeCard
              key={`${purpose}|${now?.state ?? 'none'}|${now?.changedAt ?? ''}`}
              purpose={purpose}
              label={t(PURPOSE_TEXT[purpose].label)}
              description={t(PURPOSE_TEXT[purpose].description)}
              state={now?.state ?? 'none'}
              changedAt={now?.changedAt ?? null}
              adult={adult}
            />
          );
        })}
      </section>

      <section className="space-y-3" aria-labelledby="export-title">
        <h2 id="export-title" className={sectionTitleClass}>
          {t('Your data')}
        </h2>
        <div className={`${cardClass} space-y-3`}>
          <p className="text-sm text-neutral-800">{t('Download your profile, workouts, logged sets, check-ins and consent records as a JSON file.')}</p>
          <ExportDataButton />
        </div>
      </section>

      <section className="space-y-3" aria-labelledby="request-title">
        <h2 id="request-title" className={sectionTitleClass}>
          {t('Privacy request')}
        </h2>
        <div className={`${cardClass} space-y-4`}>
          <p className="text-sm text-neutral-800">
            {t('Ask for a copy, a correction, an export, a deletion or to stop future use. Your coach receives the request.')}
          </p>
          <PrivacyRequestForm />
        </div>
        {requests.length > 0 ? (
          <ul className="space-y-2">
            {requests.map((request) => (
              <li key={request.id} className={`${cardClass} text-sm text-neutral-800`}>
                {t(REQUEST_KIND_LABEL[request.kind]) ?? request.kind} · {t(request.status)} · <LocalTime iso={request.created_at} />
              </li>
            ))}
          </ul>
        ) : null}
      </section>
    </>
  );
}
