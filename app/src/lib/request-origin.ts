import { headers } from 'next/headers';

// The public origin of this request, for links that go out by email or get copied (invites, email confirmation).
export async function requestOrigin(): Promise<string> {
  const requestHeaders = await headers();
  const host = requestHeaders.get('x-forwarded-host') ?? requestHeaders.get('host') ?? 'localhost:3001';
  const isLocal = host.startsWith('localhost') || host.startsWith('127.') || host.startsWith('[::1]');
  const proto = requestHeaders.get('x-forwarded-proto') ?? (isLocal ? 'http' : 'https');
  return `${proto}://${host}`;
}

// Where links in the app's emails point. SITE_URL pins it on the live site; without it, the address the coach is using.
export async function emailLinkOrigin(): Promise<string> {
  const configured = process.env.SITE_URL?.trim().replace(/\/+$/, '');
  return configured || (await requestOrigin());
}
