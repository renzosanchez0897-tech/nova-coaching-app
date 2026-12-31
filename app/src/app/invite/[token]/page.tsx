import Link from 'next/link';
import type { ReactNode } from 'react';
import { signOut } from '@/app/_actions/auth';
import { AuthBackdrop } from '@/components/auth-backdrop';
import { SubmitButton } from '@/components/submit-button';
import { linkClass } from '@/components/styles';
import { isInviteToken, toInvitePreview, type InvitePreview } from '@/lib/invite';
import { getViewer } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { AcceptInviteForm, CoachProfileForm } from './accept-invite-form';
import { getT } from '@/lib/language/server';
import { useT } from '#language';

// The link in the Add coach email. A new coach creates their profile here: the email is the invited one and cannot be
// changed. Someone who already has a login with that email signs in, then joins.
export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const t = await getT();
  const { token } = await params;
  const invitePath = `/invite/${token}`;
  if (!isInviteToken(token)) return <NotWorking preview={{ status: 'invalid', accountName: null }} />;

  const supabase = await createClient();
  const { data: rows } = await supabase.rpc('coach_invite_preview', { p_token: token });
  const preview = toInvitePreview(Array.isArray(rows) ? rows[0] : rows);
  if (preview.status !== 'valid') return <NotWorking preview={preview} />;

  const viewer = await getViewer();
  const from = preview.invitedBy ?? preview.accountName;
  const intro = (
    <p className="text-sm text-neutral-700">
      {from === preview.accountName ? (
        <>
          {t('You were added as a coach of')} <span className="font-semibold text-neutral-900">{preview.accountName}</span>.
        </>
      ) : (
        <>
          {t('{0} added you as a coach of', from)} <span className="font-semibold text-neutral-900">{preview.accountName}</span>.
        </>
      )}
    </p>
  );

  if (!viewer) {
    return (
      <Shell title={t('Create your coach profile')}>
        {intro}
        <CoachProfileForm token={token} email={preview.email} name={preview.invitedName} signInHref={`/sign-in?next=${encodeURIComponent(invitePath)}`} />
      </Shell>
    );
  }

  const { data: auth } = await supabase.auth.getUser();
  const signedInEmail = auth.user?.email?.toLowerCase() ?? '';

  if (viewer.role !== 'none') {
    return (
      <Shell title={t('Join as coach')}>
        {intro}
        <p className="text-sm text-neutral-700">
          {t('You are signed in as {0}, a login that already belongs to a coaching account. This invite is for {1}. Sign out, then open the link again.', signedInEmail || t('someone'), preview.email)}
        </p>
        <SignOutHere next={invitePath} />
      </Shell>
    );
  }

  if (signedInEmail !== preview.email) {
    return (
      <Shell title={t('Join as coach')}>
        {intro}
        <p className="text-sm text-neutral-700">
          {t('This invite is for {0}, but you are signed in as {1}. Sign out, then open the link again.', preview.email, signedInEmail || t('another email'))}
        </p>
        <SignOutHere next={invitePath} />
      </Shell>
    );
  }

  return (
    <Shell title={t('Join as coach')}>
      {intro}
      <p className="text-sm text-neutral-700">{t('Signed in as {0}. Check your name, then join.', signedInEmail)}</p>
      <AcceptInviteForm token={token} name={preview.invitedName} />
    </Shell>
  );
}

function Shell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <AuthBackdrop title={title}>
      <div className="auth-panel space-y-4 rounded-2xl p-6">{children}</div>
    </AuthBackdrop>
  );
}

const NOT_WORKING: Record<Exclude<InvitePreview['status'], 'valid'>, string> = {
  used: 'This invite has already been used. If it was yours, sign in.',
  cancelled: 'This invite was cancelled. Ask the account owner to send a new one.',
  expired: 'This invite has expired. Ask the account owner to send it again.',
  invalid: 'This invite link does not work. Ask the account owner to send a new one.',
};

function NotWorking({ preview }: { preview: Exclude<InvitePreview, { status: 'valid' }> }) {
  const t = useT();
  return (
    <Shell title={t('Invite')}>
      <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">
        {t(NOT_WORKING[preview.status])}
      </p>
      <p className="text-sm">
        <Link href="/sign-in" className={linkClass}>
          {t('Go to sign in')}
        </Link>
      </p>
    </Shell>
  );
}

function SignOutHere({ next }: { next: string }) {
  const t = useT();
  return (
    <form action={signOut}>
      <input type="hidden" name="next" value={next} />
      <SubmitButton label={t('Sign out')} pendingLabel={t('Signing out...')} variant="secondary" />
    </form>
  );
}
