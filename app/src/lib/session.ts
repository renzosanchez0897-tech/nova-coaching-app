import { cache } from 'react';
import { notFound, redirect } from 'next/navigation';
import type { User } from '@supabase/supabase-js';
import { viewedClientId } from './client-view/request';
import { createClient } from './supabase/server';
import { greetingFirstName } from './greeting';

export type Viewer =
  | { role: 'coach'; userId: string; accountId: string; isOwner: boolean }
  // clientView is set when a coach is looking at this client's app (Client view): read only, with the client's name.
  | { role: 'client'; userId: string; clientId: string; accountId: string; clientView?: { name: string } }
  | { role: 'none'; userId: string };

// The signed-in user's id, email and sign-up details, read from the sign-in token. The token's signature is checked
// in the app with the project's public signing key, so no call goes to the Supabase auth server (that call took a
// round trip on every page). Null when nobody is signed in, or when the token is not valid (sign in again).
// A network failure while renewing the token is thrown, not taken for "signed out".
export type SignedInClaims = { userId: string; email: string | null; metadata: Record<string, unknown> };

export const getSignedInClaims = cache(async (): Promise<SignedInClaims | null> => {
  const supabase = await createClient({ asSelf: true });
  const { data, error } = await supabase.auth.getClaims();
  if (error) {
    if (error.name === 'AuthRetryableFetchError') throw error;
    return null;
  }
  const claims = data?.claims;
  if (!claims || typeof claims.sub !== 'string' || claims.sub === '') return null;
  return {
    userId: claims.sub,
    email: typeof claims.email === 'string' ? claims.email : null,
    metadata: (claims.user_metadata as Record<string, unknown> | undefined) ?? {},
  };
});

// Who is signed in, and what they are in this app. Null when nobody is signed in.
// Cached per request, so a layout and a page can both call it.
export const getViewer = cache(async (): Promise<Viewer | null> => {
  const signedIn = await getSignedInClaims();
  if (!signedIn) return null;
  const userId = signedIn.userId;

  // Both reads at once: a person is a coach (an active membership) or a client (an active client row).
  const supabase = await createClient({ asSelf: true });
  const [membershipResult, clientResult] = await Promise.all([
    supabase.from('memberships').select('account_id, role').eq('user_id', userId).eq('status', 'active').maybeSingle(),
    supabase.from('clients').select('id, account_id').eq('user_id', userId).eq('status', 'active').maybeSingle(),
  ]);
  if (membershipResult.error) throw membershipResult.error;
  const membership = membershipResult.data;
  if (membership) {
    return {
      role: 'coach',
      userId,
      accountId: membership.account_id,
      isOwner: membership.role === 'owner',
    };
  }

  if (clientResult.error) throw clientResult.error;
  const client = clientResult.data;
  if (client) {
    return { role: 'client', userId, clientId: client.id, accountId: client.account_id };
  }

  return { role: 'none', userId };
});

export async function requireCoach(): Promise<Extract<Viewer, { role: 'coach' }>> {
  const viewer = await getViewer();
  if (!viewer) redirect('/sign-in');
  if (viewer.role !== 'coach') redirect('/');
  return viewer;
}

// The client a coach is viewing, as the client pages expect it. Null on every other page. Only a coach can view a client,
// and only one of their own account: anyone else is sent away, the same as on the coach pages.
const getClientView = cache(async (): Promise<Extract<Viewer, { role: 'client' }> | null> => {
  const clientId = await viewedClientId();
  if (!clientId) return null;
  const coach = await requireCoach();
  const supabase = await createClient({ asSelf: true });
  const { data, error } = await supabase.from('clients').select('id, name, user_id').eq('id', clientId).eq('account_id', coach.accountId).maybeSingle();
  if (error) throw error;
  if (!data) notFound();
  const client = data as { id: string; name: string; user_id: string | null };
  return { role: 'client', userId: client.user_id ?? '', clientId: client.id, accountId: coach.accountId, clientView: { name: client.name } };
});

export async function requireClient(): Promise<Extract<Viewer, { role: 'client' }>> {
  const view = await getClientView();
  if (view) return view;
  const viewer = await getViewer();
  if (!viewer) redirect('/sign-in');
  if (viewer.role !== 'client') redirect('/');
  return viewer;
}

// Name from sign-up. Stored in the user's metadata and copied into the profile on first use.
export function displayNameOf(user: User): string {
  const name = user.user_metadata?.display_name;
  return typeof name === 'string' && name.trim() !== '' ? name.trim() : 'Member';
}

// The first word of the name the person typed, for the greeting in the sidebar. The profile name wins, then the name from
// sign-up, then the coaching account name typed on the coach sign-up. Null when none is on file. An email address, or the
// email's own name before the @, does not count.
export async function signedInFirstName(): Promise<string | null> {
  const view = await getClientView();
  if (view?.clientView) return greetingFirstName([view.clientView.name], undefined);

  const signedIn = await getSignedInClaims();
  if (!signedIn) return null;

  const supabase = await createClient({ asSelf: true });
  const { data: profile } = await supabase.from('profiles').select('display_name').eq('user_id', signedIn.userId).maybeSingle();
  return greetingFirstName(
    [profile?.display_name, metadataText(signedIn.metadata.display_name), metadataText(signedIn.metadata.account_name)],
    signedIn.email ?? undefined,
  );
}

function metadataText(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}
