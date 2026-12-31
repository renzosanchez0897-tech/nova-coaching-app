import Link from 'next/link';
import { AuthBackdrop } from '@/components/auth-backdrop';
import { linkClass } from '@/components/styles';
import { ForgotPasswordForm } from './forgot-password-form';
import { getT } from '@/lib/language/server';

const MESSAGES: Record<string, string> = {
  link: 'That link did not work. It may be more than an hour old or already used, or it was opened in a different browser from the one where you asked for it. Ask for a new link below.',
};

// Forgot password: the person types their email and gets a link to choose a new password. Coaches and clients alike.
export default async function ForgotPasswordPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const t = await getT();
  const params = await searchParams;
  const message = params.error ? MESSAGES[params.error] : undefined;

  return (
    <AuthBackdrop title={t('Forgot password')}>
      {message ? (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">
          {t(message)}
        </p>
      ) : null}
      <div className="auth-panel space-y-4 rounded-2xl p-6">
        <p className="text-sm text-neutral-700">{t('Enter the email you sign in with. We will email you a link to choose a new password.')}</p>
        <ForgotPasswordForm />
        <p className="text-sm">
          <Link href="/sign-in" className={`${linkClass} inline-flex min-h-11 items-center`}>
            {t('Back to sign in')}
          </Link>
        </p>
      </div>
    </AuthBackdrop>
  );
}
