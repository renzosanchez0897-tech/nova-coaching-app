import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';

// Signs the browser out when the signed-in account has no coaching account to go to, then shows the reason on sign-in.
export async function GET(request: NextRequest) {
  const supabase = await createClient();
  await supabase.auth.signOut();
  return NextResponse.redirect(new URL('/sign-in?error=no-account', request.url));
}
