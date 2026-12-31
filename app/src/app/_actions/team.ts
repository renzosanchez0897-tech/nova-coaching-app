'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { readString } from '@/lib/input';
import { createInviteToken, inviteUrl, isInviteEmail, isInviteToken, toInvitePreview } from '@/lib/invite';
import { coachInviteEmail, sendMail } from '@/lib/mail';
import { isWeightUnit } from '@/lib/constants';
import type { FormState } from '@/lib/form-state';
import { emailLinkOrigin } from '@/lib/request-origin';
import { requireCoach, getViewer } from '@/lib/session';
import { userMessage } from '@/lib/errors';
import { createClient } from '@/lib/supabase/server';

type Supabase = Awaited<ReturnType<typeof createClient>>;

// Creates the invite and emails the link. The link is never shown on screen. If the email cannot go out, the invite is
// cancelled again, so no working link is left that nobody received.
async function sendCoachInvite(supabase: Supabase, accountId: string, email: string, name: string): Promise<{ error: string } | { sentTo: string }> {
  const token = createInviteToken();
  const { data: inviteId, error } = await supabase.rpc('create_coach_invite', {
    p_account_id: accountId,
    p_token: token,
    p_email: email,
    p_name: name,
  });
  if (error || typeof inviteId !== 'string') return { error: userMessage(error, 'Could not add the coach. Try again.') };

  const { data: rows } = await supabase.rpc('coach_invite_preview', { p_token: token });
  const preview = toInvitePreview(Array.isArray(rows) ? rows[0] : rows);
  const origin = await emailLinkOrigin();
  const sent = await sendMail(
    coachInviteEmail({
      to: preview.status === 'valid' ? preview.email : email,
      name: preview.status === 'valid' && preview.invitedName ? preview.invitedName : name,
      accountName: preview.accountName ?? 'your coaching account',
      invitedBy: preview.status === 'valid' ? preview.invitedBy : null,
      link: inviteUrl(origin, token),
    }),
  );
  if (!sent.ok) {
    await supabase.rpc('revoke_coach_invite', { p_invite_id: inviteId });
    return {
      error:
        sent.reason === 'not_configured'
          ? 'Email sending is not set up yet, so no invite went out.'
          : 'The email could not be sent, so the invite was cancelled. Try again in a minute.',
    };
  }
  return { sentTo: preview.status === 'valid' ? preview.email : email };
}

// Owner only: adds a coach by name and email. The person gets an email with a link to create their coach profile.
export async function addCoach(_state: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCoach();
  if (!viewer.isOwner) return { error: 'Only the owner can add coaches.' };

  const name = readString(formData, 'name');
  const email = readString(formData, 'email').toLowerCase();
  const values = { name, email };
  const fieldErrors: Record<string, string> = {};
  if (name === '' || name.length > 80) fieldErrors.name = 'Enter their name, up to 80 characters.';
  if (!isInviteEmail(email)) fieldErrors.email = 'Enter a valid email address.';
  if (Object.keys(fieldErrors).length > 0) return { fieldErrors, values };

  const supabase = await createClient();
  const result = await sendCoachInvite(supabase, viewer.accountId, email, name);
  if ('error' in result) return { error: result.error, values };

  revalidatePath('/coach/team');
  return { message: `Invite sent to ${result.sentTo}. The link works for 7 days.` };
}

// Owner only: sends a pending invite again with a new link. The old link stops working.
export async function resendCoachInvite(_state: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCoach();
  if (!viewer.isOwner) return { error: 'Only the owner can send invites.' };
  const inviteId = readString(formData, 'inviteId');

  const supabase = await createClient();
  const { data: invite, error } = await supabase
    .from('coach_invites')
    .select('email, invited_name')
    .eq('id', inviteId)
    .eq('account_id', viewer.accountId)
    .is('used_at', null)
    .is('revoked_at', null)
    .maybeSingle();
  if (error) return { error: userMessage(error, 'Could not send it again. Try again.') };
  if (!invite?.email) return { error: 'That invite is no longer pending.' };

  const result = await sendCoachInvite(supabase, viewer.accountId, invite.email, invite.invited_name ?? invite.email);
  if ('error' in result) return { error: result.error };

  revalidatePath('/coach/team');
  return { message: `Sent again to ${result.sentTo}. The old link no longer works.` };
}

export async function revokeInvite(formData: FormData): Promise<void> {
  const viewer = await requireCoach();
  if (!viewer.isOwner) throw new Error('Only the owner can cancel invites.');
  const inviteId = readString(formData, 'inviteId');

  const supabase = await createClient();
  const { error } = await supabase.rpc('revoke_coach_invite', { p_invite_id: inviteId });
  if (error) throw new Error(userMessage(error, 'Could not cancel the invite.'));
  revalidatePath('/coach/team');
}

export async function removeCoach(formData: FormData): Promise<void> {
  const viewer = await requireCoach();
  if (!viewer.isOwner) throw new Error('Only the owner can remove a coach.');
  const membershipId = readString(formData, 'membershipId');

  const supabase = await createClient();
  const { error } = await supabase.rpc('remove_coach', { p_membership_id: membershipId });
  if (error) throw new Error(userMessage(error, 'Could not remove the coach.'));
  revalidatePath('/coach/team');
}

export async function updateAccount(_state: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCoach();
  if (!viewer.isOwner) return { error: 'Only the owner can change the account.' };

  const name = readString(formData, 'name');
  const unit = readString(formData, 'unit');
  const values = { name, unit };
  const fieldErrors: Record<string, string> = {};
  if (name === '' || name.length > 80) fieldErrors.name = 'Enter an account name, up to 80 characters.';
  if (!isWeightUnit(unit)) fieldErrors.unit = 'Choose kg or lb.';
  if (Object.keys(fieldErrors).length > 0) return { fieldErrors, values };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('accounts')
    .update({ name, weight_unit: unit })
    .eq('id', viewer.accountId)
    .select('id');
  if (error) return { error: userMessage(error, 'Could not save. Try again.'), values };
  // RLS filters the row out for a non-owner, so an empty result means nothing changed.
  if (!data || data.length === 0) return { error: 'You do not have permission to change the account.', values };

  revalidatePath('/coach/team');
  return { message: 'Account saved.', values };
}

// Joins the account from the invite page, signed in with the invited email.
export async function acceptInvite(_state: FormState, formData: FormData): Promise<FormState> {
  const token = readString(formData, 'token');
  if (!isInviteToken(token)) return { error: 'This invite is no longer valid.' };
  const name = readString(formData, 'name');
  const values = { name };
  if (name === '' || name.length > 80) return { fieldErrors: { name: 'Enter your name, up to 80 characters.' }, values };

  const viewer = await getViewer();
  if (!viewer) redirect(`/sign-in?next=${encodeURIComponent(`/invite/${token}`)}`);
  if (viewer.role !== 'none') return { error: 'This login already belongs to a coaching account.', values };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('accept_coach_invite', { p_token: token, p_display_name: name });
  if (error) return { error: userMessage(error, 'Could not join. Try again.'), values };

  if (data === 'ok') redirect('/coach');
  if (data === 'already_linked') return { error: 'This login already belongs to a coaching account.', values };
  if (data === 'wrong_email') return { error: 'This invite is for a different email address.', values };
  return { error: 'This invite is no longer valid.', values };
}
