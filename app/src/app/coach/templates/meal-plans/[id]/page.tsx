import { notFound } from 'next/navigation';
import { MealPlanBuilder } from '@/components/meal-plan/builder';
import { foodCategories, loadFoodsByIds, loadMealPlanTemplate } from '@/lib/meal-plan/data';
import { foodIdsIn } from '@/lib/meal-plan/parse';
import { isUuid } from '@/lib/input';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

// An existing meal plan template, opened in the builder. Foods it uses are loaded so their numbers show.
export default async function EditMealPlanPage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await requireCoach();
  const { id } = await params;
  if (!isUuid(id)) notFound();

  const supabase = await createClient();
  const plan = await loadMealPlanTemplate(supabase, id);
  if (!plan) notFound();

  const foodIds = foodIdsIn(plan.document).filter(isUuid);
  const [foods, categories] = await Promise.all([loadFoodsByIds(supabase, foodIds), foodCategories(supabase, viewer.accountId)]);

  return (
    <MealPlanBuilder
      templateId={plan.id}
      initialName={plan.name}
      initialPlanType={plan.planType}
      initialDocument={plan.document}
      initialFoods={foods}
      categories={categories}
    />
  );
}
