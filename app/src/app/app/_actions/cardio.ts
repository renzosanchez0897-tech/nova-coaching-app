'use server';

import { revalidatePath } from 'next/cache';
import { isUuid, readString } from '@/lib/input';
import { requireClient } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

// The client marks one of their own cardio sessions done (done = yes) or not done again. The database checks the session is theirs.
export async function setCardioDone(formData: FormData): Promise<void> {
  await requireClient();
  const id = readString(formData, 'id');
  if (!isUuid(id)) return;
  const supabase = await createClient();
  const { error } = await supabase.rpc('complete_cardio_session', { p_id: id, p_done: readString(formData, 'done') === 'yes' });
  if (error) throw error;
  revalidatePath('/app/today');
}
