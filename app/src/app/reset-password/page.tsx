import Link from 'next/link';
import { AuthBackdrop } from '@/components/auth-backdrop';
import { linkClass } from '@/components/styles';
import { FORGOT_PATH, signedInFromResetLinkNow } from '@/lib/password-reset';
import { createClient } from '@/lib/supabase/server';
import { ResetPasswordForm } from './reset-password-form';
import { getT } from '@/lib/language/server';

// The reset email's link opens this page (through /auth/callback or /auth/confirm), signed in. It offers the new password
// form only when that sign-in came from the link in the last hour; otherwise it sends the person to ask for a new link.
export default async function ResetPasswordPage() {
  const t = await getT();
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const fromLink = Boolean(data?.claims?.sub) && signedInFromResetLinkNow(data?.claims?.amr);
  const email = typeof data?.claims?.email === 'string' ? data.claims.email : null;

  return (
    <AuthBackdrop title={t('Choose a new password')}>
      <div className="auth-panel space-y-4 rounded-2xl p-6">
        {fromLink ? (
          <>
            {email ? <p className="text-sm text-neutral-700">{t('For {0}.', email)}</p> : null}
            <ResetPasswordForm />
          </>
        ) : (
          <>
            <p className="text-sm text-neutral-700">
              {t('This page opens from the link in your reset email, and the link works for one hour. Ask for a new one.')}
            </p>
            <p className="text-sm">
              <Link href={FORGOT_PATH} className={`${linkClass} inline-flex min-h-11 items-center`}>
                {t('Email me a new link')}
              </Link>
            </p>
          </>
        )}
      </div>
    </AuthBackdrop>
  );
}
