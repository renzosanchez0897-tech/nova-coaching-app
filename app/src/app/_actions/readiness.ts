'use server';

import { revalidatePath } from 'next/cache';
import type { FormState } from '@/lib/form-state';
import { readString } from '@/lib/input';
import { cleanSettings, settingsErrors, type SettingsInput } from '@/lib/readiness';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

// The owner's app name, welcome message and intake decision. Only the owner can save them, and the database
// policy checks the same thing. Nothing is sent to a client: the welcome text is stored for when clients see it.

export async function saveReadinessSettings(_state: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCoach();
  if (!viewer.isOwner) return { error: 'Only the owner can change these settings.' };

  const input: SettingsInput = {
    app_name: readString(formData, 'app_name'),
    welcome_message: readString(formData, 'welcome_message'),
    intake_decision: readString(formData, 'intake_decision'),
  };
  const values: Record<string, string> = { ...input };
  const fieldErrors = settingsErrors(input);
  if (Object.keys(fieldErrors).length > 0) return { error: 'Check the highlighted fields.', fieldErrors, values };

  const supabase = await createClient();
  const { error } = await supabase.from('account_settings').upsert(
    {
      account_id: viewer.accountId,
      ...cleanSettings(input),
      updated_by: viewer.userId,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'account_id' },
  );
  if (error) return { error: 'The settings could not be saved. Try again.', values };

  revalidatePath('/coach/readiness');
  return { message: 'Saved.', values };
}
