import { signOut } from '@/app/_actions/auth';
import { LanguageRow } from '@/components/language-row';
import { SubmitButton } from '@/components/submit-button';
import { cardClass, sectionTitleClass } from '@/components/styles';
import { inLeague } from '@/lib/client-settings';
import { localIsoDate } from '@/lib/dates';
import { isAdult } from '@/lib/age';
import { getSignedInClaims, requireClient } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { DeletionRequestForm } from './deletion-request-form';
import { PasswordForm } from './password-form';
import { PreferencesForm, type PreferenceValues } from './preferences-form';
import { ProfileForm, type ProfileValues } from './profile-form';
import { getT } from '@/lib/language/server';

const DEFAULT_PREFERENCES: PreferenceValues = {
  weight_unit: 'lb',
  body_unit: 'cm',
  temperature_unit: 'c',
  distance_unit: 'km',
  workout_weight_unit: 'lb',
  show_todo_count: true,
  league_opt_out: false,
  daily_log_reminder: 'follow_coach',
};

// Profile, units and features, and the account. Changes take effect on the next page; stored values never change with units.
export default async function SettingsPage() {
  const t = await getT();
  const viewer = await requireClient();
  const supabase = await createClient();
  const [clientResult, profileResult, prefsResult, signedIn] = await Promise.all([
    supabase.from('clients').select('name, birth_date').eq('id', viewer.clientId).single(),
    supabase.from('client_profiles').select('phone, gender').eq('client_id', viewer.clientId).maybeSingle(),
    supabase
      .from('client_preferences')
      .select('weight_unit, body_unit, temperature_unit, distance_unit, workout_weight_unit, show_todo_count, league_opt_out, daily_log_reminder')
      .eq('client_id', viewer.clientId)
      .maybeSingle(),
    getSignedInClaims(),
  ]);
  if (clientResult.error) throw clientResult.error;
  if (profileResult.error) throw profileResult.error;
  if (prefsResult.error) throw prefsResult.error;

  const client = clientResult.data as { name: string; birth_date: string | null };
  const profile: ProfileValues = {
    name: client.name,
    phone: (profileResult.data as { phone: string | null } | null)?.phone ?? '',
    gender: (profileResult.data as { gender: string | null } | null)?.gender ?? '',
    birth_date: client.birth_date,
  };
  const prefs: PreferenceValues = (prefsResult.data as PreferenceValues | null) ?? DEFAULT_PREFERENCES;
  const today = localIsoDate();
  const adult = isAdult(client.birth_date, today);
  const inTheLeague = inLeague(client.birth_date, prefs.league_opt_out, today);
  const email = signedIn?.email ?? '';

  return (
    <div className="space-y-6">
      <h1 className="font-serif text-3xl font-medium">{t('Settings')}</h1>

      {adult ? null : (
        <div className={`${cardClass} text-sm text-neutral-800`}>
          {t('Clients under 18 need guardian consent before they can use the app. Ask your coach. Until then, the league, AI, marketing, recording, health-app sync and sharing stay off.')}
        </div>
      )}

      <section className="space-y-3" aria-labelledby="profile-title">
        <h2 id="profile-title" className={sectionTitleClass}>
          {t('Profile')}
        </h2>
        <div className={cardClass}>
          <ProfileForm profile={profile} />
        </div>
      </section>

      <section className={cardClass} aria-labelledby="language-title">
        <LanguageRow />
      </section>

      <section className="space-y-3" aria-labelledby="preferences-title">
        <h2 id="preferences-title" className={sectionTitleClass}>
          {t('Units and features')}
        </h2>
        <div className={cardClass}>
          <PreferencesForm key={JSON.stringify(prefs)} prefs={prefs} adult={adult} />
          <p className="mt-4 text-sm text-neutral-600">
            {inTheLeague ? t('You are in the Performance League.') : t('You are not in the Performance League.')}
          </p>
        </div>
      </section>

      <section className="space-y-3" aria-labelledby="account-title">
        <h2 id="account-title" className={sectionTitleClass}>
          {t('Account')}
        </h2>
        <div className={`${cardClass} space-y-4`}>
          <p className="text-sm text-neutral-800">
            {t('Email:')} <span className="font-mono">{email}</span>
          </p>
          <div className="space-y-3 border-t border-neutral-200 pt-4">
            <h3 className="text-sm font-semibold text-neutral-900">{t('Change password')}</h3>
            <PasswordForm />
          </div>
          <form action={signOut} className="border-t border-neutral-200 pt-4">
            <SubmitButton label={t('Sign out')} pendingLabel={t('Signing out...')} variant="secondary" />
          </form>
          <div className="space-y-2 border-t border-neutral-200 pt-4">
            <p className="text-sm text-neutral-800">
              {t('To delete your account, send a request. Your coach receives it and acts on it. Nothing is deleted from this page.')}
            </p>
            <DeletionRequestForm />
          </div>
        </div>
      </section>
    </div>
  );
}
