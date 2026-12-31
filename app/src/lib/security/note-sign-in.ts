import { createHash, randomUUID } from 'node:crypto';
import { cookies, headers } from 'next/headers';
import { isUuid } from '@/lib/input';
import type { createClient } from '@/lib/supabase/server';
import { deviceName, placeName } from './device';

const DEVICE_COOKIE = 'nova_device';
const DEVICE_SECONDS = 400 * 86_400; // The longest a browser keeps a cookie.

// Notes a coach's sign-in for the separate watchman (coaching-platform/watchman). Call it right after the sign-in works, with the same Supabase client.
// A browser is recognised by a random cookie. The database gets only a mark made from it, so nobody can copy the cookie
// from there. The database ignores anyone who is not a coach, and they get no cookie.
// A failure here never stops the sign-in.
export async function noteCoachSignIn(supabase: Awaited<ReturnType<typeof createClient>>): Promise<void> {
  try {
    const [cookieStore, headerStore] = await Promise.all([cookies(), headers()]);
    const known = cookieStore.get(DEVICE_COOKIE)?.value;
    const device = known && isUuid(known) ? known : randomUUID();
    const { data: noted, error } = await supabase.rpc('record_coach_sign_in', {
      p_device_mark: createHash('sha256').update(device).digest('hex'),
      p_device: deviceName(headerStore.get('user-agent')),
      p_place: placeName(headerStore.get('x-vercel-ip-city'), headerStore.get('x-vercel-ip-country')),
    });
    if (error) throw new Error(error.message);
    if (noted !== true) return;
    cookieStore.set(DEVICE_COOKIE, device, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      maxAge: DEVICE_SECONDS,
    });
  } catch (error) {
    console.error('Could not note the sign-in.', error instanceof Error ? error.message : error);
  }
}
