'use server';

import { revalidatePath } from 'next/cache';
import { userMessage } from '@/lib/errors';
import { isUuid } from '@/lib/input';
import { validateFoodInput, type FoodInput } from '@/lib/meal-plan/food-data';
import { duplicateFood, insertFood, loadFoodsByIds, loadMealPlanTemplate, searchFoods } from '@/lib/meal-plan/data';
import { copyName, MAX_PLAN_NAME, prepareForSave, saveProblems } from '@/lib/meal-plan/doc';
import { parseDocument, foodIdsIn } from '@/lib/meal-plan/parse';
import type { Food } from '@/lib/meal-plan/types';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

const DOCUMENT_MAX_BYTES = 300000;
const LIST_PATH = '/coach/templates/meal-plans';

export type SaveTemplateResult = { ok: true; id: string } | { ok: false; error: string };
export type ActionResult = { ok: true } | { ok: false; error: string };

// Saves a meal plan template. The document comes from the browser, so it is checked here again, then every food in it is
// confirmed to be visible to this coach before the row is written. Row-level security is the last check.
export async function saveMealPlanTemplate(input: {
  id: string | null;
  name: string;
  planType: 'food' | 'macro';
  document: unknown;
}): Promise<SaveTemplateResult> {
  const viewer = await requireCoach();
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (name === '') return { ok: false, error: 'Give the plan a name to save it.' };
  if (name.length > MAX_PLAN_NAME) return { ok: false, error: `The name is longer than ${MAX_PLAN_NAME} characters.` };
  if (input.planType !== 'food' && input.planType !== 'macro') return { ok: false, error: 'Choose a plan type.' };
  if (input.id !== null && !isUuid(input.id)) return { ok: false, error: 'That plan could not be found.' };

  const parsed = parseDocument(input.document);
  if (!parsed.ok) return { ok: false, error: `The plan could not be read: ${parsed.error}` };
  const document = prepareForSave(parsed.value);

  const problems = saveProblems(name, input.planType, document);
  if (problems.length) return { ok: false, error: problems[0].message };

  const size = new TextEncoder().encode(JSON.stringify(document)).length;
  if (size > DOCUMENT_MAX_BYTES) return { ok: false, error: 'This plan is too large to save. Split it into two plans.' };

  const ids = foodIdsIn(document);
  if (ids.some((id) => !isUuid(id))) return { ok: false, error: 'A food in this plan could not be read.' };
  const supabase = await createClient();
  if (ids.length) {
    const visible = await loadFoodsByIds(supabase, ids);
    if (visible.length !== ids.length) {
      return { ok: false, error: 'A food in this plan is no longer available. Remove it and save again.' };
    }
  }

  const row = { name, plan_type: input.planType, document };
  if (input.id === null) {
    const { data, error } = await supabase
      .from('meal_plan_templates')
      .insert({ ...row, account_id: viewer.accountId, created_by: viewer.userId })
      .select('id')
      .single();
    if (error) return { ok: false, error: userMessage(error, 'The plan could not be saved.') };
    revalidatePath(LIST_PATH);
    return { ok: true, id: (data as { id: string }).id };
  }

  const { data, error } = await supabase.from('meal_plan_templates').update(row).eq('id', input.id).select('id');
  if (error) return { ok: false, error: userMessage(error, 'The plan could not be saved.') };
  if (!data || data.length === 0) return { ok: false, error: 'That plan could not be found.' };
  revalidatePath(LIST_PATH);
  revalidatePath(`${LIST_PATH}/${input.id}`);
  return { ok: true, id: input.id };
}

// Saves a copy of a template, named "(copy)", with every menu, meal, food and note. It goes through the same checks as any
// other save. Clients keep the plans they already have.
export async function duplicateMealPlanTemplate(id: string): Promise<SaveTemplateResult> {
  await requireCoach();
  if (!isUuid(id)) return { ok: false, error: 'That plan could not be found.' };
  const source = await loadMealPlanTemplate(await createClient(), id);
  if (!source) return { ok: false, error: 'That plan could not be found.' };
  return saveMealPlanTemplate({ id: null, name: copyName(source.name), planType: source.planType, document: source.document });
}

export async function deleteMealPlanTemplate(id: string): Promise<ActionResult> {
  await requireCoach();
  if (!isUuid(id)) return { ok: false, error: 'That plan could not be found.' };
  const supabase = await createClient();
  const { data, error } = await supabase.from('meal_plan_templates').delete().eq('id', id).select('id');
  if (error) return { ok: false, error: userMessage(error, 'The plan could not be deleted.') };
  if (!data || data.length === 0) return { ok: false, error: 'That plan could not be found.' };
  revalidatePath(LIST_PATH);
  return { ok: true };
}

// A coach adds a food to My Foods. Only the coach's own account can see it; starter foods are never changed.
export async function createMyFood(input: unknown): Promise<{ ok: true; food: Food } | { ok: false; error: string }> {
  const viewer = await requireCoach();
  const checked = validateFoodInput(input);
  if (!checked.ok) return { ok: false, error: checked.error };
  const value: FoodInput = checked.value;
  const supabase = await createClient();
  try {
    const id = await insertFood(supabase, viewer.accountId, viewer.userId, value);
    const [food] = await loadFoodsByIds(supabase, [id]);
    return { ok: true, food };
  } catch (error) {
    if ((error as { code?: string }).code === '23505') return { ok: false, error: 'You already have a food with that name.' };
    return { ok: false, error: userMessage(error as { message?: string; code?: string }, 'The food could not be saved.') };
  }
}

// Copies a starter food into the coach's My Foods so the coach can change its numbers.
export async function copyFoodToMyFoods(sourceId: string): Promise<{ ok: true; food: Food } | { ok: false; error: string }> {
  const viewer = await requireCoach();
  if (!isUuid(sourceId)) return { ok: false, error: 'That food could not be found.' };
  const supabase = await createClient();
  try {
    const copy = await duplicateFood(supabase, viewer.accountId, viewer.userId, sourceId);
    if (!copy) return { ok: false, error: 'That food could not be found.' };
    const [food] = await loadFoodsByIds(supabase, [copy.id]);
    return { ok: true, food };
  } catch (error) {
    return { ok: false, error: userMessage(error as { message?: string; code?: string }, 'The food could not be copied.') };
  }
}

// The Food Database panel: a page of starter foods, or the coach's My Foods, filtered by a search term and a category.
export async function searchFoodsAction(input: {
  q: string;
  category: string;
  offset: number;
}): Promise<{ ok: true; foods: Food[]; total: number } | { ok: false; error: string }> {
  const viewer = await requireCoach();
  const supabase = await createClient();
  try {
    const { foods, total } = await searchFoods(supabase, viewer.accountId, {
      q: typeof input.q === 'string' ? input.q : '',
      category: typeof input.category === 'string' ? input.category : '',
      offset: typeof input.offset === 'number' ? input.offset : 0,
    });
    return { ok: true, foods, total };
  } catch (error) {
    return { ok: false, error: userMessage(error as { message?: string; code?: string }, 'The foods could not be searched.') };
  }
}
