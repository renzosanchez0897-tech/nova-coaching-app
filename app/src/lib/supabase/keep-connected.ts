// "Keep me connected" on the sign-in and sign-up forms.
// Ticked: the sign-in lasts as long as the browser keeps its cookies (the default).
// Not ticked: the cookies have no expiry, so the browser drops them when it closes.
// The choice is also stored in a cookie, so the proxy and the server client refresh the session with the same rule.

export const KEEP_CONNECTED_COOKIE = 'keep_connected';
export const KEEP_CONNECTED_SECONDS = 400 * 24 * 60 * 60;

// No stored choice counts as kept connected, which is how the app behaved before this choice existed.
export function isKeptConnected(stored: string | undefined): boolean {
  return stored !== '0';
}

// Removes the expiry from a cookie, so it lasts only until the browser closes.
export function sessionOnly<T extends { maxAge?: number; expires?: Date | string | number }>(options: T | undefined): T | undefined {
  if (!options) return options;
  return { ...options, maxAge: undefined, expires: undefined };
}
