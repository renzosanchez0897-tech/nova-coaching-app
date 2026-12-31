'use server';

import { revalidatePath } from 'next/cache';
import { CONSENT_VERSION } from '@/lib/consent';
import { isConsentPurpose, isPrivacyRequestKind } from '@/lib/client-settings';
import { userMessage } from '@/lib/errors';
import type { FormState } from '@/lib/form-state';
import { readString } from '@/lib/input';
import { requireClient } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

const DETAILS_LIMIT = 1000;

// Saves a grant or a withdrawal for one purpose. The button sends the action; the database checks the age rule.
export async function setPurposeConsent(_state: FormState, formData: FormData): Promise<FormState> {
  await requireClient();
  const purpose = readString(formData, 'purpose');
  const action = readString(formData, 'action');
  if (!isConsentPurpose(purpose) || (action !== 'granted' && action !== 'withdrawn')) {
    return { error: 'That choice is not available. Reload the page and try again.' };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc('record_purpose_consent', {
    p_purpose: purpose,
    p_action: action,
    p_version: CONSENT_VERSION,
    p_detail: null,
  });
  if (error) return { error: userMessage(error, 'Could not save your choice. Try again.') };

  revalidatePath('/app/privacy');
  return { message: action === 'granted' ? 'Saved. Permission recorded.' : 'Withdrawn. Future use stops.' };
}

// A privacy request. It is recorded for the coach to act on; nothing is erased here.
export async function submitPrivacyRequest(_state: FormState, formData: FormData): Promise<FormState> {
  await requireClient();
  const kind = readString(formData, 'kind');
  const details = readString(formData, 'details');
  const values = { kind, details };

  const fieldErrors: Record<string, string> = {};
  if (!isPrivacyRequestKind(kind)) fieldErrors.kind = 'Choose what you are asking for.';
  if (details.length > DETAILS_LIMIT) fieldErrors.details = `Keep the details to ${DETAILS_LIMIT} characters.`;
  if (Object.keys(fieldErrors).length > 0) return { error: 'Check the highlighted fields.', fieldErrors, values };

  const supabase = await createClient();
  const { error } = await supabase.rpc('create_privacy_request', { p_kind: kind, p_details: details });
  if (error) return { error: userMessage(error, 'Could not send the request. Try again.'), values };

  revalidatePath('/app/privacy');
  return { message: 'Request sent. Your coach will see it.' };
}
