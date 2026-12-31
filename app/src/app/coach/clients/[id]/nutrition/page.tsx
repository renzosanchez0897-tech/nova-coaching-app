import { notFound } from 'next/navigation';
import { MacroBreakdown } from '@/components/meal-plan/macro-rings';
import { cardClass, sectionTitleClass } from '@/components/styles';
import { loadImportedHistory } from '@/lib/clients/imported-history';
import { isUuid } from '@/lib/input';
import { listMealPlanTemplates, loadFoodsByIds } from '@/lib/meal-plan/data';
import { planTotals, targetDiffers, type PlanItem } from '@/lib/meal-plan/plan-totals';
import type { Food } from '@/lib/meal-plan/types';
import { planItemAmount } from '@/lib/nutrition';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { ImportedSections } from '../imported-sections';
import { TemplatePicker } from './template-picker';
import { getT } from '@/lib/language/server';
import { useT } from '#language';

type PlanRow = { id: string; kcal_target: number; menu_name: string | null };
type AlternateMenuRow = { position: number; name: string; kcal_target: number };
type ItemRow = PlanItem & { position: number; foods: { name: string } | null };
type MealRow = { id: string; name: string; position: number; menu_position: number; meal_items: ItemRow[] };

// One diet of the client's plan: its ring with the calories its foods add up to, then its meals. A plan with one diet gets
// the full width, so the ring and its list sit side by side.
function DietCard({ name, alone, targetKcal, meals, foods }: { name: string; alone: boolean; targetKcal: number; meals: MealRow[]; foods: Map<string, Food> }) {
  const t = useT();
  const totals = planTotals(meals.flatMap((meal) => meal.meal_items), foods);
  return (
    <article className={`${cardClass} space-y-5`}>
      <h3 className="font-semibold text-neutral-900">{name}</h3>
      <div className={`grid items-center gap-4 ${alone ? 'sm:grid-cols-[auto_1fr] sm:gap-6' : ''}`}>
        <MacroBreakdown totals={totals} scopeLabel={name} caption={t('kcal a day')} compact={!alone}>
          {targetDiffers(targetKcal, totals.kcal) ? (
            <p className="text-sm text-amber-900">
              {t("The client's daily target is {0} kcal. These foods add up to {1} kcal.", targetKcal, Math.round(totals.kcal))}
            </p>
          ) : null}
        </MacroBreakdown>
      </div>
      <ul className="divide-y divide-neutral-200 border-t border-neutral-200">
        {meals.map((meal) => (
          <li key={meal.id} className="space-y-1 py-3 last:pb-0">
            <p className="flex items-baseline justify-between gap-3">
              <span className="font-medium text-neutral-900">{meal.name}</span>
              <span className="shrink-0 text-sm tabular-nums text-neutral-700">{Math.round(planTotals(meal.meal_items, foods).kcal)} kcal</span>
            </p>
            <ul className="text-sm text-neutral-800">
              {[...meal.meal_items]
                .sort((a, b) => a.position - b.position)
                .map((item, index) => (
                  <li key={index}>
                    {planItemAmount(item)} {item.foods?.name ?? t('food')}
                  </li>
                ))}
            </ul>
          </li>
        ))}
      </ul>
    </article>
  );
}

export default async function CoachNutritionPage({ params }: { params: Promise<{ id: string }> }) {
  const t = await getT();
  const viewer = await requireCoach();
  const { id } = await params;
  if (!isUuid(id)) notFound();

  const supabase = await createClient();
  const [clientResult, planResult] = await Promise.all([
    supabase.from('clients').select('id, name').eq('id', id).maybeSingle(),
    supabase
      .from('nutrition_plans')
      .select('id, kcal_target, menu_name')
      .eq('client_id', id)
      .is('ended_at', null)
      .maybeSingle(),
  ]);
  if (clientResult.error) throw clientResult.error;
  if (planResult.error) throw planResult.error;
  if (!clientResult.data) notFound();

  const client = clientResult.data as { id: string; name: string };
  const plan = planResult.data as PlanRow | null;

  // Every menu of the plan: the main menu's meals are menu_position 0, each alternate menu has its own number.
  let meals: MealRow[] = [];
  let alternates: AlternateMenuRow[] = [];
  let foods = new Map<string, Food>();
  if (plan) {
    const [mealsResult, alternatesResult] = await Promise.all([
      supabase
        .from('nutrition_meals')
        .select('id, name, position, menu_position, meal_items(food_id, grams, quantity, position, foods(name))')
        .eq('plan_id', plan.id)
        .order('menu_position')
        .order('position'),
      supabase
        .from('nutrition_menus')
        .select('position, name, kcal_target')
        .eq('plan_id', plan.id)
        .order('position'),
    ]);
    if (mealsResult.error) throw mealsResult.error;
    if (alternatesResult.error) throw alternatesResult.error;
    meals = (mealsResult.data ?? []) as unknown as MealRow[];
    alternates = (alternatesResult.data ?? []) as unknown as AlternateMenuRow[];
    const foodIds = [...new Set(meals.flatMap((meal) => meal.meal_items.map((item) => item.food_id)))];
    foods = new Map((await loadFoodsByIds(supabase, foodIds)).map((food) => [food.id, food]));
  }
  const diets = plan ? [{ position: 0, name: plan.menu_name ?? 'Main menu', kcal_target: plan.kcal_target }, ...alternates] : [];

  const history = await loadImportedHistory(supabase, id);
  const templates = await listMealPlanTemplates(supabase, viewer.accountId);

  return (
    <>
      <section className="space-y-3" aria-labelledby="current-title">
        <h2 id="current-title" className={sectionTitleClass}>
          {t('Current plan')}
        </h2>
        {plan ? (
          <div className="grid items-start gap-4 grid-cols-[repeat(auto-fit,minmax(min(100%,18rem),1fr))]">
            {diets.map((diet) => (
              <DietCard
                key={diet.position}
                name={diet.name}
                alone={diets.length === 1}
                targetKcal={diet.kcal_target}
                meals={meals.filter((meal) => meal.menu_position === diet.position)}
                foods={foods}
              />
            ))}
          </div>
        ) : (
          <p className="text-neutral-700">{t('No plan yet. Copy a meal plan template below.')}</p>
        )}
      </section>

      <section className="space-y-3" aria-labelledby="template-title">
        <h2 id="template-title" className={sectionTitleClass}>
          {t('Set the plan from a meal plan template')}
        </h2>
        <p className="text-sm text-neutral-700">
          {t("Copies the template into this client's plan. Saving ends the current plan. Later changes to the template's meals don't change the copy, but the client always sees the template's latest instructions for the client.")}
        </p>
        <TemplatePicker clientId={client.id} templates={templates} />
      </section>

      <ImportedSections
        profile={history.profile}
        weight={history.weight}
        checkIns={history.checkIns}
        intakes={history.intakes}
        answers={history.answers}
        programs={history.programs}
        mealPlans={history.mealPlans}
        workouts={history.workouts}
        clientId={id}
        canUsePlans={viewer.isOwner}
        checkInPhotos={history.checkInPhotos}
        canUploadPhotos={viewer.isOwner}
        only={['mealPlans']}
      />
    </>
  );
}
