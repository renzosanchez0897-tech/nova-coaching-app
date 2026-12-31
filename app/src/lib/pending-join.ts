import { cookies } from 'next/headers';
import { isValidJoinCode } from '@/lib/join-code';

// A new client's join code and name, kept in their own browser while they open the confirmation email. The email link comes
// back to the same browser, so it can finish joining without asking again.
const COOKIE = 'nova_join';

export async function rememberPendingJoin(code: string, name: string): Promise<void> {
  (await cookies()).set(COOKIE, JSON.stringify({ code, name }), {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 86_400,
  });
}

// Used once: reading it also removes it.
export async function takePendingJoin(): Promise<{ code: string; name: string } | null> {
  const cookieStore = await cookies();
  const saved = cookieStore.get(COOKIE)?.value;
  if (!saved) return null;
  cookieStore.delete(COOKIE);
  try {
    const { code, name } = JSON.parse(saved);
    return typeof code === 'string' && isValidJoinCode(code) && typeof name === 'string' ? { code, name } : null;
  } catch {
    return null;
  }
}
