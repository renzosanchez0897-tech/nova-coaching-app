'use server';

import { revalidatePath } from 'next/cache';
import { isIsoDate } from '@/lib/dates';
import { userMessage } from '@/lib/errors';
import type { FormState } from '@/lib/form-state';
import { isUuid, readString } from '@/lib/input';
import { loadFoodsByIds, loadMealPlanTemplate } from '@/lib/meal-plan/data';
import { foodIdsOf, templateToClientPlan } from '@/lib/meal-plan/to-client-plan';
import { validateGrams } from '@/lib/nutrition';
import { requireClient, requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

// Form size. The form renders the same count.
const LOG_ROWS = 6;

function echo(formData: FormData): Record<string, string> {
  const values: Record<string, string> = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === 'string') values[key] = value;
  }
  return values;
}

// Copies a meal plan template into a client's nutrition plan. The copy is a snapshot: later edits to the template do not
// change it. The database function checks that the coach owns the client.
export async function copyMealPlanTemplateToClient(_state: FormState, formData: FormData): Promise<FormState> {
  await requireCoach();
  const clientId = readString(formData, 'clientId');
  const templateId = readString(formData, 'templateId');
  const values = echo(formData);
  if (!isUuid(clientId)) return { error: 'That client could not be found.', values };
  if (!isUuid(templateId)) return { fieldErrors: { templateId: 'Choose a meal plan template.' }, values };

  const supabase = await createClient();
  const template = await loadMealPlanTemplate(supabase, templateId);
  if (!template) return { error: 'That meal plan template could not be found.', values };
  const foods = new Map((await loadFoodsByIds(supabase, foodIdsOf(template))).map((food) => [food.id, food]));
  const result = templateToClientPlan(template, foods);
  if (!result.ok) return { error: result.error, values };

  const { plan } = result;
  const { error } = await supabase.rpc('assign_nutrition_plan', {
    p_client_id: clientId,
    p_kcal_target: plan.kcal,
    p_protein_g: plan.protein,
    p_carbs_g: plan.carbs,
    p_fat_g: plan.fat,
    p_meals: plan.meals,
    p_menu_name: plan.menuName,
    // Every alternate menu, in the template's order. Each keeps its own name and targets.
    p_alternate_menus: plan.alternateMenus.map((menu) => ({
      name: menu.name,
      kcal_target: menu.kcal,
      protein_g: menu.protein,
      carbs_g: menu.carbs,
      fat_g: menu.fat,
      meals: menu.meals,
    })),
    // The client's meal plan shows this template's name and its instructions for the client, read live.
    p_template_id: template.id,
  });
  if (error) return { error: userMessage(error, 'Could not copy the plan. Try again.'), values };

  revalidatePath(`/coach/clients/${clientId}/nutrition`);
  revalidatePath('/app/nutrition');
  return { message: `Copied "${template.name}" to the client's plan. The previous plan has ended.` };
}

// The client logs one day. The day's entries are replaced. Consent and the active plan are checked in the database.
export async function logMeal(_state: FormState, formData: FormData): Promise<FormState> {
  await requireClient();
  const logDate = readString(formData, 'logDate');
  const values = echo(formData);
  if (!isIsoDate(logDate)) return { error: 'Open the page again from today.', values };

  const fieldErrors: Record<string, string> = {};
  const items: { food_id: string; grams: number }[] = [];
  for (let row = 0; row < LOG_ROWS; row += 1) {
    const food = readString(formData, `food${row}`);
    const grams = readString(formData, `grams${row}`);
    if (food === '' && grams === '') continue;
    if (!isUuid(food)) {
      fieldErrors[`food${row}`] = 'Choose a food.';
      continue;
    }
    const checked = validateGrams(grams);
    if (!checked.ok) {
      fieldErrors[`grams${row}`] = checked.error;
      continue;
    }
    items.push({ food_id: food, grams: checked.value });
  }
  if (Object.keys(fieldErrors).length > 0) return { fieldErrors, values };
  if (items.length === 0) return { error: 'Add at least one food with grams.', values };

  const supabase = await createClient();
  const { error } = await supabase.rpc('log_meal', { p_log_date: logDate, p_items: items });
  if (error) return { error: userMessage(error, 'Could not save the log. Try again.'), values };

  revalidatePath('/app/nutrition');
  return { message: 'Logged for the day. Saving again replaces this day\'s entries.' };
}
