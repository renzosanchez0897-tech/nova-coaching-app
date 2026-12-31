import { redirect } from 'next/navigation';
import { AuthBackdrop } from '@/components/auth-backdrop';
import { safeNextPath } from '@/lib/input';
import { getViewer } from '@/lib/session';
import { SignInForm } from './sign-in-form';
import { getT } from '@/lib/language/server';

const MESSAGES: Record<string, string> = {
  confirm: 'That link is old or was already used. Clients: choose Client and press “First time? Join with your code”. We send a new email if you still need one.',
  confirmed: 'Your email is confirmed. Clients: press “First time? Join with your code” below to finish. Coaches: open your invite link again.',
  join: 'Your email is confirmed, but the join code did not work. Check the code and your email with your coach, then press “First time? Join with your code” below.',
  'no-account':
    'This login is not linked to a coaching account. Clients: press “First time? Join with your code” and enter the code from your newest invite email, with the same email and password. Coaches: the account owner adds you by email.',
};

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string }>;
}) {
  const t = await getT();
  const params = await searchParams;
  const next = safeNextPath(params.next, '/');
  const viewer = await getViewer();
  if (viewer) redirect(next);
  const message = params.error ? MESSAGES[params.error] : undefined;
  const confirmed = params.error === 'confirmed';

  return (
    <AuthBackdrop title={t('Sign in')}>
      {message ? (
        <p
          role={confirmed ? 'status' : 'alert'}
          className={`rounded-md px-3 py-2 text-sm ${confirmed ? 'bg-emerald-50 text-emerald-900' : 'bg-red-50 text-red-800'}`}
        >
          {t(message)}
        </p>
      ) : null}
      <div className="auth-panel rounded-2xl p-6">
        <SignInForm next={next} startAs={next.startsWith('/invite/') ? 'coach' : 'client'} />
      </div>
    </AuthBackdrop>
  );
}
