import { removeCoach, revokeInvite } from '@/app/_actions/team';
import { ConfirmForm } from '@/components/confirm-form';
import { LocalTime } from '@/components/local-time';
import { SubmitButton } from '@/components/submit-button';
import { buttonClass, cardClass, sectionTitleClass } from '@/components/styles';
import { formatUsd, monthlyPriceCents } from '@/lib/pricing';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { AccountForm, AddCoachForm, ResendInviteForm } from './team-forms';
import { getT } from '@/lib/language/server';

type Member = { id: string; user_id: string; role: 'owner' | 'coach' };
type Invite = { id: string; email: string; invited_name: string | null; created_at: string; expires_at: string };
type Joined = { id: string; email: string; invited_name: string | null; used_at: string };

const JOINED_DAYS = 14;

export default async function TeamPage() {
  const t = await getT();
  const viewer = await requireCoach();
  const supabase = await createClient();

  const [accountResult, membersResult] = await Promise.all([
    supabase.from('accounts').select('id, name, weight_unit').eq('id', viewer.accountId).single(),
    supabase
      .from('memberships')
      .select('id, user_id, role')
      .eq('account_id', viewer.accountId)
      .eq('status', 'active')
      .order('role', { ascending: false }),
  ]);
  if (accountResult.error) throw accountResult.error;
  if (membersResult.error) throw membersResult.error;
  const account = accountResult.data;
  const members = (membersResult.data ?? []) as Member[];

  const profilesResult = await supabase
    .from('profiles')
    .select('user_id, display_name')
    .in(
      'user_id',
      members.map((member) => member.user_id),
    );
  if (profilesResult.error) throw profilesResult.error;
  const names = new Map((profilesResult.data ?? []).map((profile) => [profile.user_id, profile.display_name as string]));

  let invites: Invite[] = [];
  let joined: Joined[] = [];
  if (viewer.isOwner) {
    const now = new Date();
    const [pendingResult, joinedResult] = await Promise.all([
      supabase
        .from('coach_invites')
        .select('id, email, invited_name, created_at, expires_at')
        .eq('account_id', viewer.accountId)
        .not('email', 'is', null)
        .is('used_at', null)
        .is('revoked_at', null)
        .gt('expires_at', now.toISOString())
        .order('created_at'),
      supabase
        .from('coach_invites')
        .select('id, email, invited_name, used_at')
        .eq('account_id', viewer.accountId)
        .not('email', 'is', null)
        .gt('used_at', new Date(now.getTime() - JOINED_DAYS * 86_400_000).toISOString())
        .order('used_at', { ascending: false }),
    ]);
    if (pendingResult.error) throw pendingResult.error;
    if (joinedResult.error) throw joinedResult.error;
    invites = (pendingResult.data ?? []) as Invite[];
    joined = (joinedResult.data ?? []) as Joined[];
  }

  const coachCount = members.length;
  const price = formatUsd(monthlyPriceCents(Math.max(coachCount, 1)));

  return (
    <>
      <section className="space-y-3">
        <h1 className="text-2xl font-semibold">{t('Team')}</h1>
        <div className={`${cardClass} space-y-2`}>
          <p className="text-neutral-900">
            <span className="font-semibold">{coachCount}</span> {t('billable {0} (owner included). Monthly price: ', coachCount === 1 ? t('coach') : t('coaches'))}
            <span className="font-semibold">{price}</span>.
          </p>
          <p className="text-sm text-neutral-700">
            {t('The price is $90 plus $10 for each extra coach. Billing is not active yet, so you are not charged. Clients are not counted.')}
          </p>
        </div>
      </section>

      <section className="space-y-3" aria-labelledby="coaches-title">
        <h2 id="coaches-title" className={sectionTitleClass}>
          {t('Coaches')}
        </h2>
        <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200 bg-white">
          {members.map((member) => (
            <li key={member.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
              <span>
                <span className="font-medium text-neutral-900">{names.get(member.user_id) ?? t('Member')}</span>
                <span className="text-sm text-neutral-700">{member.role === 'owner' ? ` ${t('· Owner')}` : ` ${t('· Coach')}`}</span>
              </span>
              {viewer.isOwner && member.role === 'coach' ? (
                <ConfirmForm action={removeCoach} message={t('Remove this coach? They lose access at once.')}>
                  <input type="hidden" name="membershipId" value={member.id} />
                  <SubmitButton label={t('Remove coach')} pendingLabel={t('Removing...')} variant="secondary" />
                </ConfirmForm>
              ) : null}
            </li>
          ))}
        </ul>

        {viewer.isOwner ? (
          <>
            {joined.length > 0 ? (
              <ul className="space-y-2" aria-label={t('Recently joined')}>
                {joined.map((invite) => (
                  <li key={invite.id} role="status" className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
                    {t('{0} ({1}) joined', invite.invited_name ?? invite.email, invite.email)} <LocalTime iso={invite.used_at} />.
                  </li>
                ))}
              </ul>
            ) : null}

            <details className={`${cardClass} group space-y-4`}>
              <summary className={`${buttonClass} w-fit cursor-pointer list-none [&::-webkit-details-marker]:hidden`}>{t('Add coach')}</summary>
              <div className="space-y-4 pt-4">
                <p className="text-sm text-neutral-700">
                  {t('They get an email with a link to create their coach profile. The link works once, for 7 days, and only with this email. Only you, the owner, can add coaches.')}
                </p>
                <AddCoachForm />
              </div>
            </details>

            <h3 className="pt-2 font-medium text-neutral-900">{t('Pending invites')}</h3>
            {invites.length === 0 ? (
              <p className="text-sm text-neutral-700">{t('No pending invites.')}</p>
            ) : (
              <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200 bg-white">
                {invites.map((invite) => (
                  // Keyed by email: Resend replaces the invite, and the row keeps its "Sent again" message.
                  <li key={invite.email} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3 text-sm">
                    <span className="text-neutral-800">
                      <span className="font-medium text-neutral-900">{invite.invited_name ?? invite.email}</span> · {invite.email}
                      <br />
                      {t('Sent')} <LocalTime iso={invite.created_at} />{t(', works until')} <LocalTime iso={invite.expires_at} />
                    </span>
                    <span className="flex flex-wrap items-start gap-2">
                      <ResendInviteForm inviteId={invite.id} />
                      <ConfirmForm action={revokeInvite} message={t('Cancel this invite? The link stops working at once.')}>
                        <input type="hidden" name="inviteId" value={invite.id} />
                        <SubmitButton label={t('Cancel invite')} pendingLabel={t('Cancelling...')} variant="secondary" />
                      </ConfirmForm>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : null}
      </section>

      <section className="space-y-3" aria-labelledby="account-title">
        <h2 id="account-title" className={sectionTitleClass}>
          {t('Account')}
        </h2>
        <div className={cardClass}>
          {viewer.isOwner ? (
            <AccountForm name={account.name} unit={account.weight_unit} />
          ) : (
            <p className="text-neutral-800">
              {t('{0} · weights in {1}. Only the owner can change these.', account.name, account.weight_unit)}
            </p>
          )}
        </div>
      </section>
    </>
  );
}
