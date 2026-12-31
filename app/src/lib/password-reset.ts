// Forgot password: the email's link signs the person in, and the reset page lets them choose a new password without the
// old one. That page works only for a sign-in that came from such a link in the last hour, so a phone left signed in is
// not enough to change someone's password.

export const FORGOT_PATH = '/forgot-password';
export const RESET_PATH = '/reset-password';
// How long after opening the link the new password can be saved. The link itself also runs out after an hour.
export const RESET_WINDOW_SECONDS = 60 * 60;

// Supabase writes how a sign-in happened into the token's amr list. Its standard reset email signs in with 'recovery';
// the /auth/confirm link (docs/email-setup/reset-password.html) signs in with 'otp'. The app has no other email-link
// sign-in, so either one, recent enough, means the person opened a reset link.
export function signedInFromResetLink(amr: unknown, nowSeconds: number): boolean {
  if (!Array.isArray(amr)) return false;
  return amr.some((entry: unknown) => {
    if (!entry || typeof entry !== 'object') return false;
    const { method, timestamp } = entry as { method?: unknown; timestamp?: unknown };
    if (method !== 'recovery' && method !== 'otp') return false;
    if (typeof timestamp !== 'number') return false;
    const age = nowSeconds - timestamp;
    return age >= -60 && age <= RESET_WINDOW_SECONDS;
  });
}

// The return address for the reset email's link. The callback exchanges the link's code, then opens the reset page.
export function resetRedirectUrl(origin: string): string {
  return `${origin}/auth/callback?next=${encodeURIComponent(RESET_PATH)}`;
}

// The same check against the current time, for the reset page and its action.
export function signedInFromResetLinkNow(amr: unknown): boolean {
  return signedInFromResetLink(amr, Math.floor(Date.now() / 1000));
}
