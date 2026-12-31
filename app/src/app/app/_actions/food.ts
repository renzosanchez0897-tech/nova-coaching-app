'use server';

import { revalidatePath } from 'next/cache';
import { isMeal } from '@/lib/food-diary';
import { userMessage } from '@/lib/errors';
import { isIsoDate } from '@/lib/dates';
import type { FormState } from '@/lib/form-state';
import { isUuid, parseWhole, readString } from '@/lib/input';
import { validateGrams } from '@/lib/nutrition';
import { requireClient } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { WATER_MAX_CUPS } from '@/lib/food-diary';

const CONSENT_MESSAGE = 'Accept the privacy text before you log. Open the Privacy page to accept it.';

// Logging needs the privacy text accepted, the same rule the Nutrition page applied.
async function hasConsent(clientId: string): Promise<boolean> {
  const supabase = await createClient();
  const { data, error } = await supabase.from('consent_records').select('id').eq('client_id', clientId).limit(1);
  if (error) throw error;
  return (data ?? []).length > 0;
}

// Adds one food to one meal of a day. The database checks the day is in the window and the food is in the library.
export async function addFoodItem(_state: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireClient();
  const date = readString(formData, 'date');
  const meal = readString(formData, 'meal');
  const foodId = readString(formData, 'foodId');
  const grams = readString(formData, 'grams');
  const values = { meal, foodId, grams };

  if (!isIsoDate(date)) return { error: 'Open the food diary again.', values };
  if (!(await hasConsent(viewer.clientId))) return { error: CONSENT_MESSAGE, values };

  const fieldErrors: Record<string, string> = {};
  if (!isMeal(meal)) fieldErrors.meal = 'Choose the meal.';
  if (!isUuid(foodId)) fieldErrors.foodId = 'Choose a food from the list.';
  const checked = validateGrams(grams);
  if (!checked.ok) fieldErrors.grams = checked.error;
  if (Object.keys(fieldErrors).length > 0) return { error: 'Check the highlighted fields.', fieldErrors, values };

  const supabase = await createClient();
  const { error } = await supabase.rpc('add_meal_item', {
    p_log_date: date,
    p_meal: meal,
    p_food_id: foodId,
    p_grams: checked.ok ? checked.value : 0,
  });
  if (error) return { error: userMessage(error, 'Could not add the food. Try again.'), values };

  revalidatePath('/app/food');
  return { message: 'Added.', values: {} };
}

// Removes one of the client's own items.
export async function removeFoodItem(formData: FormData): Promise<void> {
  await requireClient();
  const id = readString(formData, 'id');
  if (!isUuid(id)) return;
  const supabase = await createClient();
  const { error } = await supabase.rpc('remove_meal_item', { p_item_id: id });
  if (error) throw error;
  revalidatePath('/app/food');
}

// Sets the cups of water for a day. The two buttons send the new count.
export async function setWater(formData: FormData): Promise<void> {
  const viewer = await requireClient();
  const date = readString(formData, 'date');
  const cups = parseWhole(readString(formData, 'cups'));
  if (!isIsoDate(date) || cups === null || cups > WATER_MAX_CUPS) return;
  if (!(await hasConsent(viewer.clientId))) return;
  const supabase = await createClient();
  const { error } = await supabase.rpc('set_water_cups', { p_date: date, p_cups: cups });
  if (error) throw error;
  revalidatePath('/app/food');
}
