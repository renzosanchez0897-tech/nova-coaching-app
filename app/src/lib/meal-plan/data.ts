// Reads and writes meal plan templates and foods through the signed-in coach's Supabase client. Row-level security decides
// what each coach can see: starter foods, their own foods, and their own account's templates. Server-only.
import type { createClient } from '@/lib/supabase/server';
import { MY_FOODS, equivalentLabel, foodFromRow, type FoodInput, type FoodRow } from './food-data';
import { parseDocument } from './parse';
import type { Food, MealPlanTemplate } from './types';

type ServerSupabase = Awaited<ReturnType<typeof createClient>>;

const FOOD_SELECT =
  'id, name, brand, food_type, flavor, category, owner_account_id, serving_amount, serving_unit, kcal, protein_g, carbs_g, fat_g, fiber_g, micros, link, notes, food_servings(label, grams, is_default)';

export const FOOD_PAGE_SIZE = 50;

export type TemplateSummary = { id: string; name: string; planType: 'food' | 'macro'; updatedAt: string; mealCount: number };

export async function listMealPlanTemplates(supabase: ServerSupabase, accountId: string): Promise<TemplateSummary[]> {
  const { data, error } = await supabase
    .from('meal_plan_templates')
    .select('id, name, plan_type, updated_at, document')
    .eq('account_id', accountId)
    .order('updated_at', { ascending: false });
  if (error) throw error;
  return ((data ?? []) as { id: string; name: string; plan_type: 'food' | 'macro'; updated_at: string; document: { mainMenu?: unknown[] } }[]).map(
    (row) => ({
      id: row.id,
      name: row.name,
      planType: row.plan_type,
      updatedAt: row.updated_at,
      mealCount: Array.isArray(row.document?.mainMenu) ? row.document.mainMenu.length : 0,
    }),
  );
}

export async function loadMealPlanTemplate(supabase: ServerSupabase, id: string): Promise<MealPlanTemplate | null> {
  const { data, error } = await supabase
    .from('meal_plan_templates')
    .select('id, name, plan_type, document, updated_at')
    .eq('id', id)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const row = data as { id: string; name: string; plan_type: 'food' | 'macro'; document: unknown; updated_at: string };
  const parsed = parseDocument(row.document);
  if (!parsed.ok) throw new Error(`The saved plan could not be read: ${parsed.error}`);
  return { id: row.id, name: row.name, planType: row.plan_type, document: parsed.value, updatedAt: row.updated_at };
}

export async function loadFoodsByIds(supabase: ServerSupabase, ids: string[]): Promise<Food[]> {
  if (ids.length === 0) return [];
  const { data, error } = await supabase.from('foods').select(FOOD_SELECT).in('id', ids);
  if (error) throw error;
  return ((data ?? []) as unknown as FoodRow[]).map(foodFromRow);
}

/** Escapes the characters a search term cannot carry into the filter text. */
export function searchTerm(q: string): string {
  return q.replace(/[%_,()*"\\]/g, ' ').trim().slice(0, 80);
}

export async function searchFoods(
  supabase: ServerSupabase,
  accountId: string,
  options: { q: string; category: string; offset: number },
): Promise<{ foods: Food[]; total: number }> {
  let query = supabase.from('foods').select(FOOD_SELECT, { count: 'exact' });
  if (options.category === MY_FOODS) query = query.eq('owner_account_id', accountId);
  else if (options.category) query = query.eq('category', options.category).is('owner_account_id', null);
  const term = searchTerm(options.q);
  if (term) query = query.or(`name.ilike.%${term}%,brand.ilike.%${term}%`);
  const offset = Math.max(0, Math.floor(options.offset));
  const { data, error, count } = await query.order('name').range(offset, offset + FOOD_PAGE_SIZE - 1);
  if (error) throw error;
  return { foods: ((data ?? []) as unknown as FoodRow[]).map(foodFromRow), total: count ?? 0 };
}

export async function foodCategories(
  supabase: ServerSupabase,
  accountId: string,
): Promise<{ all: number; mine: number; categories: { name: string; count: number }[] }> {
  const { data, error } = await supabase.from('foods').select('category, owner_account_id');
  if (error) throw error;
  const counts = new Map<string, number>();
  let mine = 0;
  for (const row of (data ?? []) as { category: string | null; owner_account_id: string | null }[]) {
    if (row.owner_account_id) {
      if (row.owner_account_id === accountId) mine += 1;
      continue;
    }
    const name = row.category ?? 'Other';
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const categories = [...counts.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => a.name.localeCompare(b.name));
  const all = categories.reduce((s, c) => s + c.count, 0) + mine;
  return { all, mine, categories };
}

/** Saves a coach's new food and its equivalents. Returns the new food's id. */
export async function insertFood(supabase: ServerSupabase, accountId: string, userId: string, input: FoodInput): Promise<string> {
  const { data, error } = await supabase
    .from('foods')
    .insert({
      name: input.name,
      owner_account_id: accountId,
      created_by: userId,
      brand: input.brand || null,
      food_type: input.foodType || null,
      flavor: input.flavor || null,
      serving_amount: input.servingAmount,
      serving_unit: input.servingUnit,
      kcal: input.kcal,
      protein_g: input.protein,
      carbs_g: input.carbs,
      fat_g: input.fat,
      fiber_g: input.fiber,
      link: input.link || null,
      notes: input.notes || null,
    })
    .select('id')
    .single();
  if (error) throw error;
  const id = (data as { id: string }).id;
  if (input.equivalents.length) {
    const { error: servingError } = await supabase.from('food_servings').insert(
      input.equivalents.map((e) => ({ food_id: id, label: equivalentLabel(e), grams: e.grams, is_default: false })),
    );
    if (servingError) {
      await supabase.from('foods').delete().eq('id', id);
      throw servingError;
    }
  }
  return id;
}

/** Copies a food into a coach's My Foods, under a new name if the coach already has one with the same name. */
export async function duplicateFood(
  supabase: ServerSupabase,
  accountId: string,
  userId: string,
  sourceId: string,
): Promise<{ id: string; name: string } | null> {
  const { data, error } = await supabase.from('foods').select(FOOD_SELECT).eq('id', sourceId).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const source = data as unknown as FoodRow;

  for (let attempt = 0; attempt < 5; attempt++) {
    const name = attempt === 0 ? source.name : `${source.name} (copy${attempt === 1 ? '' : ` ${attempt}`})`;
    const { data: created, error: insertError } = await supabase
      .from('foods')
      .insert({
        name,
        owner_account_id: accountId,
        created_by: userId,
        brand: source.brand,
        food_type: source.food_type,
        flavor: source.flavor,
        serving_amount: source.serving_amount,
        serving_unit: source.serving_unit,
        kcal: source.kcal,
        protein_g: source.protein_g,
        carbs_g: source.carbs_g,
        fat_g: source.fat_g,
        fiber_g: source.fiber_g,
        micros: source.micros ?? {},
        link: source.link,
        notes: source.notes,
      })
      .select('id')
      .single();
    if (insertError) {
      if (insertError.code === '23505') continue; // the name is taken: try the next one
      throw insertError;
    }
    const id = (created as { id: string }).id;
    const servings = (source.food_servings ?? []).map((s) => ({ food_id: id, label: s.label, grams: Number(s.grams), is_default: false }));
    if (servings.length) {
      const { error: servingError } = await supabase.from('food_servings').insert(servings);
      if (servingError) {
        await supabase.from('foods').delete().eq('id', id);
        throw servingError;
      }
    }
    return { id, name };
  }
  throw new Error('Could not find a free name for the copy.');
}
