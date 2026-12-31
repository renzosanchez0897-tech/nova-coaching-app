'use server';

import { revalidatePath } from 'next/cache';
import { isAction, isTrigger, triggerNeedsStripe, validateAutomationName } from '@/lib/automations';
import { userMessage } from '@/lib/errors';
import type { FormState } from '@/lib/form-state';
import { isUuid, readString } from '@/lib/input';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

// A coach defines an automation. It is saved paused, and the database refuses an enabled one. A payment trigger needs a
// connected Stripe account, so the action checks the connection first. Nothing runs the automation yet.
export async function createAutomation(_state: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCoach();
  const rawName = readString(formData, 'name');
  const rawTrigger = readString(formData, 'trigger');
  const rawAction = readString(formData, 'action');
  const values = { name: rawName, trigger: rawTrigger, action: rawAction };

  const name = validateAutomationName(rawName);
  const fieldErrors: Record<string, string> = {};
  if (!name.ok) fieldErrors.name = name.error;
  if (!isTrigger(rawTrigger)) fieldErrors.trigger = 'Choose when this runs.';
  if (!isAction(rawAction)) fieldErrors.action = 'Choose what it does.';
  if (!name.ok || !isTrigger(rawTrigger) || !isAction(rawAction)) return { fieldErrors, values };

  const supabase = await createClient();

  if (triggerNeedsStripe(rawTrigger)) {
    const { data, error } = await supabase
      .from('stripe_connections')
      .select('status')
      .eq('account_id', viewer.accountId)
      .maybeSingle();
    if (error) return { error: userMessage(error, 'Could not check Stripe. Try again.'), values };
    const connection = data as { status: string } | null;
    if (connection?.status !== 'connected') {
      return { fieldErrors: { trigger: 'Connect Stripe first. Payment triggers unlock once it is connected.' }, values };
    }
  }

  const { error } = await supabase.from('automations').insert({
    account_id: viewer.accountId,
    name: name.value,
    trigger_kind: rawTrigger,
    action_kind: rawAction,
    enabled: false,
    created_by: viewer.userId,
  });
  if (error) return { error: userMessage(error, 'Could not save the automation. Try again.'), values };

  revalidatePath('/coach/automations');
  return { message: `${name.value} is saved and paused.` };
}

export type DeleteAutomationResult = { ok: true } | { ok: false; message: string };

// The coach deletes one of their automations. The database's delete policy limits this to the coach's own account.
export async function deleteAutomation(automationId: string): Promise<DeleteAutomationResult> {
  const viewer = await requireCoach();
  if (!isUuid(automationId)) return { ok: false, message: 'That automation could not be found.' };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('automations')
    .delete()
    .eq('id', automationId)
    .eq('account_id', viewer.accountId)
    .select('id');
  if (error) return { ok: false, message: userMessage(error, 'Could not delete the automation. Try again.') };
  if (!data || data.length === 0) return { ok: false, message: 'That automation could not be found.' };

  revalidatePath('/coach/automations');
  return { ok: true };
}
