import { NextResponse, type NextRequest } from 'next/server';
import { safeNextPath } from '@/lib/input';
import { FORGOT_PATH, RESET_PATH } from '@/lib/password-reset';
import { takePendingJoin } from '@/lib/pending-join';
import { noteCoachSignIn } from '@/lib/security/note-sign-in';
import { createClient } from '@/lib/supabase/server';

// The confirmation email's link lands here with a code. Exchange it for a session, finish joining a coach when a client was
// in the middle of that, then continue to the next path. The reset password email's link lands here too, with next set
// to the reset page.
export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const go = (path: string) => NextResponse.redirect(new URL(path, url.origin));
  const code = url.searchParams.get('code');
  const next = safeNextPath(url.searchParams.get('next'), '/');
  const resetting = next === RESET_PATH;
  if (!code) return go(resetting ? `${FORGOT_PATH}?error=link` : '/sign-in?error=confirm');

  const supabase = await createClient();
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  // Supabase sends a code only after it has confirmed the email. The exchange fails when the link was opened in another
  // browser than the one that signed up, so the person signs in there. A reset link that fails is old, used, or opened
  // in another browser than the one that asked for it: the person asks for a new one.
  if (error) return go(resetting ? `${FORGOT_PATH}?error=link` : '/sign-in?error=confirmed');
  if (resetting) {
    await noteCoachSignIn(supabase);
    return go(RESET_PATH);
  }

  const pending = await takePendingJoin();
  if (pending) {
    const { data: result } = await supabase.rpc('join_with_code', { p_join_code: pending.code, p_display_name: pending.name });
    if (result === 'ok') return go('/app/home');
    if (result !== 'already_linked') {
      await supabase.auth.signOut();
      return go('/sign-in?error=join');
    }
  }

  await noteCoachSignIn(supabase);
  return go(next);
}
