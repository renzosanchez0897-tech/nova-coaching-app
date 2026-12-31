import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { CLIENT_VIEW_HEADER, isClientViewPath, parseClientViewPath } from '@/lib/client-view/paths';
import { getSupabaseConfig } from '@/lib/supabase/config';
import { isKeptConnected, KEEP_CONNECTED_COOKIE, sessionOnly } from '@/lib/supabase/keep-connected';

// Passes the request on. A Client view address gets the client's own page, with the client named in a header; the header is
// removed from every other request, so it cannot be sent from outside.
function forward(request: NextRequest, view: { clientId: string; appPath: string } | null): NextResponse {
  const headers = new Headers(request.headers);
  headers.delete(CLIENT_VIEW_HEADER);
  if (!view) return NextResponse.next({ request: { headers } });

  headers.set(CLIENT_VIEW_HEADER, view.clientId);
  const url = request.nextUrl.clone();
  url.pathname = view.appPath;
  const response = NextResponse.rewrite(url, { request: { headers } });
  // The phone is shown inside the app's own pages only.
  response.headers.set('Content-Security-Policy', "frame-ancestors 'self'");
  return response;
}

// Refreshes the Supabase session cookies on each request, so a signed-in user stays signed in.
// A sign-in without "Keep me connected" keeps its cookies session-only, and the refresh keeps that rule.
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const view = parseClientViewPath(pathname);
  if (isClientViewPath(pathname)) {
    // Client view is read only. Every save in the app is a POST, so nothing but a read gets past here.
    if (request.method !== 'GET' && request.method !== 'HEAD') return new NextResponse('Client view is read only.', { status: 405 });
    if (!view) return new NextResponse('This page is not shown in Client view.', { status: 404 });
  }

  let response = forward(request, view);
  const { url, anonKey } = getSupabaseConfig();
  const keepConnected = isKeptConnected(request.cookies.get(KEEP_CONNECTED_COOKIE)?.value);

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        response = forward(request, view);
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, keepConnected ? options : sessionOnly(options));
        }
      },
    },
  });

  // getClaims checks the sign-in token here, with the project's public signing key (kept in memory), instead of asking
  // the Supabase auth server on every request. It still renews a token that has run out, which is what this is for.
  await supabase.auth.getClaims();
  return response;
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|icons/|sw.js|manifest.webmanifest|.*\\.(?:png|svg|jpg|jpeg|gif|webp)$).*)',
  ],
};
