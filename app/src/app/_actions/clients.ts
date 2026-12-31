'use server';

import { revalidatePath } from 'next/cache';
import { isUuid, readString } from '@/lib/input';
import { birthDateProblem } from '@/lib/age';
import { generateJoinCode, joinLink } from '@/lib/join-code';
import type { FormState } from '@/lib/form-state';
import { canSendMail, clientInviteEmail, sendMail } from '@/lib/mail';
import { emailLinkOrigin } from '@/lib/request-origin';
import { requireCoach } from '@/lib/session';
import { userMessage } from '@/lib/errors';
import { createClient } from '@/lib/supabase/server';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Supabase = Awaited<ReturnType<typeof createClient>>;

// Emails a client the app's link and their join code. False when the email could not go out.
async function sendClientInvite(
  supabase: Supabase,
  coach: { userId: string; accountId: string },
  client: { email: string; name: string },
  code: string,
): Promise<boolean> {
  const [profile, account] = await Promise.all([
    supabase.from('profiles').select('display_name').eq('user_id', coach.userId).maybeSingle(),
    supabase.from('accounts').select('name').eq('id', coach.accountId).maybeSingle(),
  ]);
  const origin = await emailLinkOrigin();
  const sent = await sendMail(
    clientInviteEmail({
      to: client.email,
      name: client.name,
      accountName: account.data?.name ?? 'Your coach',
      invitedBy: profile.data?.display_name ?? null,
      code,
      link: joinLink(origin, code),
      appUrl: origin,
    }),
  );
  return sent.ok;
}

// Adds a client and gives the first join code, by email too when the coach asks for it. The code is returned once, here, and
// never shown again.
export async function addClient(_state: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCoach();
  const name = readString(formData, 'name');
  const contactEmail = readString(formData, 'contactEmail').toLowerCase();
  const birthDate = readString(formData, 'birthDate');
  const programPhaseId = readString(formData, 'programPhaseId');
  const emailInvite = readString(formData, 'emailInvite');
  const values = { name, contactEmail, birthDate, programPhaseId, emailInvite };

  const fieldErrors: Record<string, string> = {};
  if (name === '' || name.length > 80) fieldErrors.name = 'Enter the client name, up to 80 characters.';
  if (contactEmail !== '' && (contactEmail.length > 200 || !EMAIL_PATTERN.test(contactEmail))) {
    fieldErrors.contactEmail = 'Enter a valid email address, or leave it blank.';
  }
  if (programPhaseId !== '' && !isUuid(programPhaseId)) fieldErrors.programPhaseId = 'Choose a phase from the list.';
  // Decision 4: 18 or over. The date is checked on the UTC day, the same day the database uses.
  const problem = birthDateProblem(birthDate, new Date().toISOString().slice(0, 10));
  if (problem === 'missing') fieldErrors.birthDate = "Enter the client's date of birth.";
  if (problem === 'invalid' || problem === 'future') fieldErrors.birthDate = 'Enter a date of birth in the past.';
  if (problem === 'under_minimum') fieldErrors.birthDate = 'Clients must be 18 or over.';
  if (Object.keys(fieldErrors).length > 0) return { fieldErrors, values };

  const code = generateJoinCode();
  const supabase = await createClient();
  const { error } = await supabase.rpc('add_client', {
    p_account_id: viewer.accountId,
    p_name: name,
    p_contact_email: contactEmail,
    p_join_code: code,
    p_birth_date: birthDate,
    p_program_phase_id: programPhaseId === '' ? null : programPhaseId,
  });
  if (error) return { error: userMessage(error, 'Could not add the client. Try again.'), values };

  revalidatePath('/coach');
  if (emailInvite === 'on' && contactEmail !== '') {
    if (await sendClientInvite(supabase, viewer, { email: contactEmail, name }, code)) {
      return { code, message: `${name} is added, and the invite went to ${contactEmail}. The code is also here, shown only once.` };
    }
    return {
      code,
      message: `${name} is added. Copy the join code now and give it to them. It is shown only once.`,
      error: 'The invite email could not be sent.',
    };
  }
  return {
    code,
    message: `${name} is added. Copy the join code now. It is shown only once.`,
  };
}

// Replaces an invited client's join code. The old code stops working at once.
export async function regenerateJoinCode(clientId: string): Promise<FormState> {
  await requireCoach();
  const code = generateJoinCode();
  const supabase = await createClient();
  const { error } = await supabase.rpc('issue_join_code', { p_client_id: clientId, p_join_code: code });
  if (error) return { error: userMessage(error, 'Could not create a new code. Try again.') };

  revalidatePath(`/coach/clients/${clientId}`);
  revalidatePath('/coach');
  return { code, message: 'New join code. The old one no longer works. Copy it now; it is shown only once.' };
}

// Emails an invited client the link with a new join code. The old code stops working at once.
export async function emailClientInvite(clientId: string): Promise<FormState> {
  const viewer = await requireCoach();
  // Checked first, so a code the client already has is not replaced for nothing.
  if (!canSendMail()) return { error: 'Email sending is not set up yet, so no invite went out.' };

  const supabase = await createClient();
  const { data: client, error: readError } = await supabase
    .from('clients')
    .select('name, contact_email, status')
    .eq('id', clientId)
    .eq('account_id', viewer.accountId)
    .maybeSingle();
  if (readError) return { error: userMessage(readError, 'Could not send the invite. Try again.') };
  if (client?.status !== 'invited') return { error: 'Only a client who has not joined yet can get an invite.' };
  if (!client.contact_email) return { error: 'Save an email for this client first.' };

  const code = generateJoinCode();
  const { error } = await supabase.rpc('issue_join_code', { p_client_id: clientId, p_join_code: code });
  if (error) return { error: userMessage(error, 'Could not create a new code. Try again.') };

  const sent = await sendClientInvite(supabase, viewer, { email: client.contact_email, name: client.name }, code);
  revalidatePath(`/coach/clients/${clientId}`);
  revalidatePath('/coach');
  return sent
    ? { code, message: `Invite sent to ${client.contact_email} with a new code. The old one no longer works.` }
    : {
        code,
        error: 'The invite email could not be sent.',
        message: 'This is their new join code. The old one no longer works. Copy it now and give it to them; it is shown only once.',
      };
}
