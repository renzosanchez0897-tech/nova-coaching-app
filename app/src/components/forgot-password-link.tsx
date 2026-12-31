import Link from 'next/link';
import { linkClass } from '@/components/styles';
import { FORGOT_PATH } from '@/lib/password-reset';
import { useT } from '#language';

// Under the password box on the sign-in forms, on a line of its own: opens the page that emails a reset link.
export function ForgotPasswordLink() {
  const t = useT();
  return (
    <div>
      <Link href={FORGOT_PATH} className={`${linkClass} inline-flex min-h-11 items-center text-sm`}>
        {t('Forgot password?')}
      </Link>
    </div>
  );
}
