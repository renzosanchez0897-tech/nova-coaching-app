import { NextResponse, type NextRequest } from 'next/server';
import { FORGOT_PATH, RESET_PATH } from '@/lib/password-reset';
import { noteCoachSignIn } from '@/lib/security/note-sign-in';
import { createClient } from '@/lib/supabase/server';

// The reset password email's link, in the form docs/email-setup/reset-password.html gives it:
// /auth/confirm?token_hash=...&type=recovery. Unlike the standard link it works in any browser, such as a phone's mail
// app opening a different browser than the one where the person asked for it. It signs the person in, then opens the
// reset page. Only reset links are handled here.
export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const go = (path: string) => NextResponse.redirect(new URL(path, url.origin));
  const tokenHash = url.searchParams.get('token_hash');
  if (!tokenHash || url.searchParams.get('type') !== 'recovery') return go(`${FORGOT_PATH}?error=link`);

  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({ type: 'recovery', token_hash: tokenHash });
  if (error) return go(`${FORGOT_PATH}?error=link`);
  // The link signed the person in: a coach's sign-in is noted, as on the sign-in page.
  await noteCoachSignIn(supabase);
  return go(RESET_PATH);
}
