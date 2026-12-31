'use server';

import { revalidatePath } from 'next/cache';
import { isUuid, readString } from '@/lib/input';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

// Marks one weekly check-in reviewed. The database records the time and the coach, and keeps the first review.
export async function markCheckInReviewed(formData: FormData): Promise<void> {
  await requireCoach();
  const id = readString(formData, 'id');
  if (!isUuid(id)) return;

  const supabase = await createClient();
  const { error } = await supabase.rpc('mark_check_in_reviewed', { p_check_in_id: id });
  if (error) throw new Error('check_in_review_failed');

  revalidatePath('/coach/check-ins');
}

// Marks one check-in made on a weekly check-in form reviewed. The first review is kept, as above.
export async function markFormCheckInReviewed(formData: FormData): Promise<void> {
  await requireCoach();
  const id = readString(formData, 'id');
  if (!isUuid(id)) return;

  const supabase = await createClient();
  const { error } = await supabase.rpc('mark_form_submission_reviewed', { p_submission_id: id });
  if (error) throw new Error('check_in_review_failed');

  revalidatePath('/coach/check-ins');
}
