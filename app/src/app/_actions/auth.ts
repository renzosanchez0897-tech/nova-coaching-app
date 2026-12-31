'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { readString, safeNextPath } from '@/lib/input';
import type { FormState } from '@/lib/form-state';
import { createClient } from '@/lib/supabase/server';
import { KEEP_CONNECTED_COOKIE, KEEP_CONNECTED_SECONDS } from '@/lib/supabase/keep-connected';
import { requestOrigin } from '@/lib/request-origin';
import { isValidJoinCode, normalizeJoinCode } from '@/lib/join-code';
import { userMessage } from '@/lib/errors';
import { isInviteToken, toInvitePreview } from '@/lib/invite';
import { rememberPendingJoin } from '@/lib/pending-join';
import { noteCoachSignIn } from '@/lib/security/note-sign-in';
import { newPasswordErrors, PASSWORD_MIN } from '@/lib/password';
import { resetRedirectUrl, signedInFromResetLinkNow } from '@/lib/password-reset';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// The "Keep me connected" tick box. Unticked means the sign-in ends when the browser closes.
function wantsKeepConnected(formData: FormData): boolean {
  return formData.get('keep') === 'on';
}

// Stores the choice before the session is made, so the session cookies follow it from the start.
async function rememberKeepConnected(keepConnected: boolean): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(KEEP_CONNECTED_COOKIE, keepConnected ? '1' : '0', {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: keepConnected ? KEEP_CONNECTED_SECONDS : undefined,
  });
}

export async function signIn(_state: FormState, formData: FormData): Promise<FormState> {
  const email = readString(formData, 'email').toLowerCase();
  const password = typeof formData.get('password') === 'string' ? String(formData.get('password')) : '';
  const next = safeNextPath(readString(formData, 'next'), '/');
  const values = { email };

  const fieldErrors: Record<string, string> = {};
  if (!EMAIL_PATTERN.test(email)) fieldErrors.email = 'Enter a valid email address.';
  if (password === '') fieldErrors.password = 'Enter your password.';
  if (Object.keys(fieldErrors).length > 0) return { fieldErrors, values };

  const keepConnected = wantsKeepConnected(formData);
  await rememberKeepConnected(keepConnected);
  const supabase = await createClient({ keepConnected });
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    const message =
      error.code === 'email_not_confirmed'
        ? 'Confirm your email first. Open the link in the message we sent you.'
        : 'Email or password is not right.';
    return { error: message, values };
  }

  await noteCoachSignIn(supabase);
  redirect(next);
}

const NOT_JOINED_YET =
  'This login is not joined to your coach yet. Enter your name and the join code from your newest invite email, with the same email and password.';

// True when a login that just signed in has never been a coach of an account nor a client of one. A row that is paused or
// removed still counts as joined, so the home page explains those as before. When this cannot be read, it counts as
// joined too, and the home page decides.
async function neverJoined(supabase: Awaited<ReturnType<typeof createClient>>, userId: string | undefined): Promise<boolean> {
  if (!userId) return false;
  try {
    const [memberships, clients] = await Promise.all([
      supabase.from('memberships').select('user_id').eq('user_id', userId).limit(1),
      supabase.from('clients').select('id').eq('user_id', userId).limit(1),
    ]);
    if (memberships.error || clients.error) return false;
    return (memberships.data?.length ?? 0) === 0 && (clients.data?.length ?? 0) === 0;
  } catch {
    return false;
  }
}

// The client sign-in. With a join code it creates the account (or signs into an existing one) and joins the coach.
// Without a code it only signs in, for a client who has already joined.
export async function signInAsClient(_state: FormState, formData: FormData): Promise<FormState> {
  const email = readString(formData, 'email').toLowerCase();
  const password = typeof formData.get('password') === 'string' ? String(formData.get('password')) : '';
  const code = normalizeJoinCode(readString(formData, 'code'));
  const name = readString(formData, 'name');
  const next = safeNextPath(readString(formData, 'next'), '/');
  const values = { email, code, name };
  const joining = code !== '';
  const keepConnected = wantsKeepConnected(formData);

  const fieldErrors: Record<string, string> = {};
  if (!EMAIL_PATTERN.test(email)) fieldErrors.email = 'Enter a valid email address.';
  if (password === '') fieldErrors.password = 'Enter your password.';
  if (joining) {
    if (name === '' || name.length > 80) fieldErrors.name = 'Enter your name, up to 80 characters.';
    if (password.length < PASSWORD_MIN) fieldErrors.password = `Use at least ${PASSWORD_MIN} characters.`;
    if (!isValidJoinCode(code)) fieldErrors.code = 'That code is not valid.';
  }
  if (Object.keys(fieldErrors).length > 0) return { fieldErrors, values };

  await rememberKeepConnected(keepConnected);
  const supabase = await createClient({ keepConnected });
  if (!joining) {
    const { data: signedIn, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      const message =
        error.code === 'email_not_confirmed'
          ? 'Confirm your email first. Open the link in the message we sent you.'
          : 'Email or password is not right.';
      return { error: message, values };
    }
    // A login whose join code did not work belongs to no coach yet, so signing in without the code would only end on
    // "not linked". It is signed out again and the code box opens, with the code from the invite link when the page has it.
    if (await neverJoined(supabase, signedIn?.user?.id)) {
      await supabase.auth.signOut();
      return { fieldErrors: { code: NOT_JOINED_YET }, values: { email, name } };
    }
    await noteCoachSignIn(supabase);
    redirect(next);
  }

  const origin = await requestOrigin();
  const { data: created, error: signUpError } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: { display_name: name },
      emailRedirectTo: `${origin}/auth/callback`,
    },
  });
  if (signUpError && !/already/i.test(signUpError.message)) {
    return { error: `Could not create the account. ${signUpError.message}`, values };
  }

  // Supabase may hide an existing email by returning a user with no identities. Either way, sign in with the password given.
  const isNewAccount = !signUpError && (created.user?.identities?.length ?? 0) > 0;
  if (!isNewAccount) {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      return {
        error: 'This email already has an account. Enter its password, or press “Forgot password?” to choose a new one.',
        values,
      };
    }
  } else if (!created.session) {
    // Email confirmation is on: the link in the email finishes joining (see app/auth/callback).
    await rememberPendingJoin(code, name);
    return { message: `We sent an email to ${email}. Open its link on this device to finish joining. If you do not see it, look in your spam folder.`, values };
  }

  const { data: result, error: joinError } = await supabase.rpc('join_with_code', {
    p_join_code: code,
    p_display_name: name,
  });
  if (joinError) return { error: userMessage(joinError, 'Could not join. Try again.'), values };
  if (result === 'ok') redirect('/app/home');
  if (result === 'already_linked') {
    await noteCoachSignIn(supabase);
    redirect('/');
  }
  if (result === 'rate_limited') return { error: 'Too many attempts. Try again later.', values };
  // A wrong code, or a code for another client. The account was just created and holds no coach, so it is signed out again. The same form, with the right code, signs it in and joins.
  await supabase.auth.signOut();
  if (result === 'wrong_email') {
    return {
      fieldErrors: { email: 'This join code is for a different email. Use the email your coach has for you, or ask your coach to check it.' },
      values,
    };
  }
  return { fieldErrors: { code: 'That code does not work. Use the one in your newest invite, or ask your coach for a new code.' }, values };
}

// The coach sign-up. A coach who is not invited also gives the coaching account's name here.
// The account itself is created the first time the coach reaches the home page (see app/page.tsx).
// The invite page's "Create your coach profile". The email comes from the invite, never from the form. With email
// confirmation off (live today), the person is signed in at once and joins the account straight away. With it on, they
// confirm first; the confirmation link brings them back to the invite page to finish.
export async function createCoachProfile(_state: FormState, formData: FormData): Promise<FormState> {
  const token = readString(formData, 'token');
  if (!isInviteToken(token)) return { error: 'This invite is no longer valid.' };
  const name = readString(formData, 'name');
  const password = typeof formData.get('password') === 'string' ? String(formData.get('password')) : '';
  const keepConnected = wantsKeepConnected(formData);
  const values = { name };

  const fieldErrors: Record<string, string> = {};
  if (name === '' || name.length > 80) fieldErrors.name = 'Enter your name, up to 80 characters.';
  if (password.length < PASSWORD_MIN) fieldErrors.password = `Use at least ${PASSWORD_MIN} characters.`;
  if (Object.keys(fieldErrors).length > 0) return { fieldErrors, values };

  const invitePath = `/invite/${token}`;
  const lookup = await createClient();
  const { data: rows } = await lookup.rpc('coach_invite_preview', { p_token: token });
  const preview = toInvitePreview(Array.isArray(rows) ? rows[0] : rows);
  if (preview.status !== 'valid') return { error: 'This invite is no longer valid. Ask the account owner for a new one.' };

  const origin = await requestOrigin();
  await rememberKeepConnected(keepConnected);
  const supabase = await createClient({ keepConnected });
  const { data, error } = await supabase.auth.signUp({
    email: preview.email,
    password,
    options: {
      data: { display_name: name },
      emailRedirectTo: `${origin}/auth/callback?next=${encodeURIComponent(invitePath)}`,
    },
  });
  // An email that already has a login: Supabase says so with confirmation off, and returns a user with no identities
  // with it on.
  const exists = error?.code === 'user_already_exists' || /already registered/i.test(error?.message ?? '') || (data.user && data.user.identities?.length === 0);
  if (exists) return { error: 'This email already has a login. Sign in below to join.', values, code: 'exists' };
  if (error) return { error: `Could not create the profile. ${error.message}`, values };

  if (!data.session) return { message: `Check ${preview.email} for a confirmation email. Its link brings you back here to finish.`, values };

  const { data: joined, error: joinError } = await supabase.rpc('accept_coach_invite', { p_token: token, p_display_name: name });
  if (joinError) return { error: userMessage(joinError, 'Your login was created, but joining failed. Open the invite link again.'), values };
  if (joined === 'ok') {
    await noteCoachSignIn(supabase);
    redirect('/coach');
  }
  return { error: 'Your login was created, but this invite no longer works. Ask the account owner for a new one.', values };
}

// Forgot password: emails a link for choosing a new password. The answer is the same whether or not the email has a
// login, so the form cannot be used to find out who uses NOVA. Supabase sends the email (through Brevo, see
// docs/email-setup) and limits how often.
export async function requestPasswordReset(_state: FormState, formData: FormData): Promise<FormState> {
  const email = readString(formData, 'email').toLowerCase();
  const values = { email };
  if (!EMAIL_PATTERN.test(email)) return { fieldErrors: { email: 'Enter a valid email address.' }, values };

  const origin = await requestOrigin();
  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: resetRedirectUrl(origin) });
  if (error) {
    if (error.status === 429) return { error: 'An email was sent a moment ago. Wait a few minutes, then try again.', values };
    return { error: 'Could not send the email. Try again in a few minutes.', values };
  }
  return {
    message: `If ${email} has a NOVA login, we sent it a link to choose a new password. Open it on this phone or computer within one hour. Not there? Look in your spam folder.`,
    values,
  };
}

// The reset page's form. It works only right after the reset email's link signed the person in (see
// lib/password-reset), so the old password is not asked for. Other signed-in devices are signed out afterwards.
// Passwords are never sent back to the page.
export async function setNewPassword(_state: FormState, formData: FormData): Promise<FormState> {
  const text = (key: string) => (typeof formData.get(key) === 'string' ? String(formData.get(key)) : '');
  const next = text('newPassword');
  const fieldErrors = newPasswordErrors(next, text('confirmPassword'));
  if (Object.keys(fieldErrors).length > 0) return { error: 'Check the highlighted fields.', fieldErrors };

  const supabase = await createClient();
  const { data, error: claimsError } = await supabase.auth.getClaims();
  if (claimsError) return { error: 'Could not check your link. Try again.' };
  const claims = data?.claims;
  if (!claims?.sub || !signedInFromResetLinkNow(claims.amr)) {
    return { error: 'This reset link has run out. Ask for a new one.', code: 'expired' };
  }

  const { error } = await supabase.auth.updateUser({ password: next });
  if (error) {
    if (error.code === 'same_password') {
      return { error: 'Check the highlighted fields.', fieldErrors: { newPassword: 'That is already your password. Sign in with it, or choose a different one.' } };
    }
    if (error.code === 'weak_password') {
      return { error: 'Check the highlighted fields.', fieldErrors: { newPassword: 'This password is too easy to guess. Choose a longer or less common one.' } };
    }
    return { error: 'Could not save the new password. Try again, or ask for a new link.' };
  }

  await supabase.auth.signOut({ scope: 'others' });
  return { message: 'Your password is changed. Use it the next time you sign in.' };
}

// A form can pass next, such as the invite page asking to come back to itself.
export async function signOut(formData?: FormData): Promise<void> {
  const next = formData instanceof FormData ? safeNextPath(readString(formData, 'next'), '/sign-in') : '/sign-in';
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect(next);
}
