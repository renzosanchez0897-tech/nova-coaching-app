import type { SupabaseClient } from '@supabase/supabase-js';
import type { ConsentPurpose } from './client-settings';

// The version of the privacy text a client accepts. The text is a DRAFT and is not approved.
// When the owner approves the text, change this to the approved version and publish the text with the same version.
export const CONSENT_VERSION = 'draft-unapproved-1';

// A version label: lowercase letters, digits, dots, dashes and underscores, 1 to 40 characters.
const VERSION_PATTERN = /^[a-z0-9][a-z0-9._-]{0,39}$/;

export function isConsentVersion(value: string): boolean {
  return VERSION_PATTERN.test(value);
}

// The purposes a client grants or withdraws one at a time (build phase C1). The latest row for a purpose decides it:
// a grant is in force, a withdrawal or no row at all is not. Withdrawing stops future use; it does not erase what was used.
export type ConsentPurposeState = 'granted' | 'withdrawn' | 'none';

export async function purposeConsentState(
  supabase: SupabaseClient,
  clientId: string,
  purpose: ConsentPurpose,
): Promise<{ state: ConsentPurposeState; changedAt: string | null }> {
  const { data, error } = await supabase
    .from('purpose_consent_events')
    .select('action, created_at')
    .eq('client_id', clientId)
    .eq('purpose', purpose)
    .order('created_at', { ascending: false })
    .limit(1);
  if (error) throw error;
  const latest = (data ?? [])[0] as { action: 'granted' | 'withdrawn'; created_at: string } | undefined;
  if (!latest) return { state: 'none', changedAt: null };
  return { state: latest.action, changedAt: latest.created_at };
}

// True only when the latest decision for the purpose is a grant. Every feature that uses the purpose calls this on the
// server before it runs.
export async function hasPurposeConsent(supabase: SupabaseClient, clientId: string, purpose: ConsentPurpose): Promise<boolean> {
  return (await purposeConsentState(supabase, clientId, purpose)).state === 'granted';
}
