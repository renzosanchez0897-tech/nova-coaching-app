import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { readOnlyClient } from '@/lib/client-view/read-only-client';
import { viewedClientId } from '@/lib/client-view/request';
import { getSupabaseConfig } from './config';
import { isKeptConnected, KEEP_CONNECTED_COOKIE, sessionOnly } from './keep-connected';

// Server-side Supabase client, bound to the request's cookies. Every query runs as the signed-in user,
// so RLS decides what comes back. A sign-in form passes keepConnected; otherwise the stored choice is used.
// In Client view (a coach looking at one client's app) it can only read, and only that client's rows. The sign-in check in
// session.ts is the one place that asks for the person's own client there, with asSelf.
export async function createClient(options: { keepConnected?: boolean; asSelf?: boolean } = {}) {
  const cookieStore = await cookies();
  const { url, anonKey } = getSupabaseConfig();
  const keepConnected = options.keepConnected ?? isKeptConnected(cookieStore.get(KEEP_CONNECTED_COOKIE)?.value);

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options: cookieOptions } of cookiesToSet) {
            cookieStore.set(name, value, keepConnected ? cookieOptions : sessionOnly(cookieOptions));
          }
        } catch {
          // Called from a Server Component, which cannot set cookies. The proxy refreshes the session.
        }
      },
    },
  });
  if (options.asSelf) return supabase;
  const clientId = await viewedClientId();
  return clientId ? readOnlyClient(supabase, clientId) : supabase;
}
