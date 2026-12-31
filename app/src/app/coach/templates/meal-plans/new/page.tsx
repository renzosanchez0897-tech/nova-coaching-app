import { MealPlanBuilder } from '@/components/meal-plan/builder';
import { emptyDocument } from '@/lib/meal-plan/doc';
import { foodCategories } from '@/lib/meal-plan/data';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

// A new meal plan template. It is saved the first time the coach presses Save.
export default async function NewMealPlanPage() {
  const viewer = await requireCoach();
  const supabase = await createClient();
  const categories = await foodCategories(supabase, viewer.accountId);

  return (
    <MealPlanBuilder
      templateId={null}
      initialName=""
      initialPlanType="food"
      initialDocument={emptyDocument()}
      initialFoods={[]}
      categories={categories}
    />
  );
}
