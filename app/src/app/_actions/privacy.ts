'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { CONSENT_VERSION } from '@/lib/consent';
import { userMessage } from '@/lib/errors';
import type { FormState } from '@/lib/form-state';
import { isUuid, readString } from '@/lib/input';
import { nameConfirmed } from '@/lib/deletion';
import { requireClient, requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

// A typed result: the JSON text and a file name when the export works, or a message when it does not.
export type ExportResult = { ok: true; filename: string; json: string } | { ok: false; error: string };

const NOT_FOUND = 'That client could not be found.';

// Records the signed-in client's acceptance of the current privacy text version.
export async function acceptConsent(): Promise<FormState> {
  await requireClient();
  const supabase = await createClient();
  const { error } = await supabase.rpc('accept_consent', { p_version: CONSENT_VERSION });
  if (error) return { error: userMessage(error, 'Could not save your consent. Try again.') };
  revalidatePath('/app/privacy');
  return { message: 'Thank you. Your consent is saved.' };
}

async function runExport(clientId: string, filePrefix: string): Promise<ExportResult> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('export_client', { p_client_id: clientId });
  if (error) return { ok: false, error: userMessage(error, 'Could not export the data. Try again.') };
  const day = new Date().toISOString().slice(0, 10);
  return { ok: true, filename: `${filePrefix}-${day}.json`, json: JSON.stringify(data, null, 2) };
}

// The signed-in client exports their own data.
export async function exportMyData(): Promise<ExportResult> {
  const viewer = await requireClient();
  return runExport(viewer.clientId, 'my-data');
}

// A coach exports one client of their account.
export async function exportClientData(clientId: string): Promise<ExportResult> {
  await requireCoach();
  if (!isUuid(clientId)) return { ok: false, error: NOT_FOUND };
  return runExport(clientId, 'client-export');
}

// A coach deletes a client. The typed name must match the client's name exactly.
export async function deleteClient(_state: FormState, formData: FormData): Promise<FormState> {
  await requireCoach();
  const clientId = readString(formData, 'clientId');
  if (!isUuid(clientId)) return { error: NOT_FOUND };

  // The typed name is read as typed, without trimming, because the rule is an exact match.
  const typed = formData.get('confirmName');
  const typedName = typeof typed === 'string' ? typed : '';
  if (typedName === '') return { fieldErrors: { confirmName: "Type the client's name to confirm." } };

  const supabase = await createClient();
  const { data: client, error: readError } = await supabase.from('clients').select('name').eq('id', clientId).maybeSingle();
  if (readError) return { error: userMessage(readError, 'Could not delete the client. Try again.') };
  if (!client) return { error: NOT_FOUND };
  if (!nameConfirmed(client.name, typedName)) {
    return { fieldErrors: { confirmName: "The name does not match. Type the client's name exactly as it appears." } };
  }

  const { error } = await supabase.rpc('delete_client', { p_client_id: clientId, p_confirm_name: typedName });
  if (error) return { error: userMessage(error, 'Could not delete the client. Try again.') };

  revalidatePath('/coach');
  redirect('/coach');
}
