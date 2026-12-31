'use server';

import { revalidatePath } from 'next/cache';
import { isIsoDate } from '@/lib/dates';
import { isUuid, readString } from '@/lib/input';
import { requireClient } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

// Marks one meal of the client's own plan complete for a day, or takes the mark off. The database checks the meal
// belongs to the client's current plan and that the day is in the window.
export async function setMealComplete(formData: FormData): Promise<void> {
  await requireClient();
  const mealId = readString(formData, 'mealId');
  const logDate = readString(formData, 'logDate');
  const done = readString(formData, 'done') === 'on';
  if (!isUuid(mealId) || !isIsoDate(logDate)) return;

  const supabase = await createClient();
  const { error } = await supabase.rpc('set_meal_complete', { p_meal_id: mealId, p_log_date: logDate, p_done: done });
  if (error) throw new Error('meal_complete_failed');

  // The day plan also shows on Today, so both pages are refreshed.
  revalidatePath('/app/diet');
  revalidatePath('/app/today');
}

export type TickResult = { ok: true } | { ok: false; error: string };

function tickError(message: string | undefined): string {
  if (message?.includes('outside_window')) return 'Meals can only be changed from two days back to tomorrow.';
  return 'That didn’t save. Check your connection and try again.';
}

// The meal plan page (phase 3): ticks one food as eaten for a day, or takes the tick off. The database checks the food is
// in the client's current plan and the day is in the window, and marks the meal complete when all its foods are ticked.
export async function setFoodEaten(itemId: string, logDate: string, done: boolean): Promise<TickResult> {
  await requireClient();
  if (!isUuid(itemId) || !isIsoDate(logDate)) return { ok: false, error: 'Open the meal plan again and try once more.' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('set_food_eaten', { p_item_id: itemId, p_log_date: logDate, p_done: done === true });
  if (error) return { ok: false, error: tickError(error.message) };
  revalidatePath('/app/diet');
  revalidatePath('/app/today');
  return { ok: true };
}

// The meal's circle on the meal plan page: ticks every food in the meal, or clears them all.
export async function setMealEaten(mealId: string, logDate: string, done: boolean): Promise<TickResult> {
  await requireClient();
  if (!isUuid(mealId) || !isIsoDate(logDate)) return { ok: false, error: 'Open the meal plan again and try once more.' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('set_meal_complete', { p_meal_id: mealId, p_log_date: logDate, p_done: done === true });
  if (error) return { ok: false, error: tickError(error.message) };
  revalidatePath('/app/diet');
  revalidatePath('/app/today');
  return { ok: true };
}
