import Link from 'next/link';
import { DeleteTemplateButton } from '@/components/meal-plan/delete-template';
import { DuplicateTemplateButton } from '@/components/meal-plan/duplicate-template';
import { buttonClass, cardClass, linkClass } from '@/components/styles';
import { PageHeader } from '@/components/ui/page-header';
import { listMealPlanTemplates } from '@/lib/meal-plan/data';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { getT } from '@/lib/language/server';

// The coach's meal plan templates. A template is built once here and assigned to clients later.
export default async function MealPlanTemplatesPage() {
  const t = await getT();
  const viewer = await requireCoach();
  const supabase = await createClient();
  const plans = await listMealPlanTemplates(supabase, viewer.accountId);

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('Meal Plan Templates')}
        description={t('{0} saved {1}', plans.length, plans.length === 1 ? t('plan') : t('plans'))}
      />

      <div>
        <Link href="/coach/templates/meal-plans/new" className={buttonClass}>
          {t('+ New meal plan template')}
        </Link>
      </div>

      {plans.length === 0 ? (
        <p className="text-neutral-700">
          {t('No meal plan templates yet. Build one from foods in the Food Database, or set daily macro targets per meal.')}
        </p>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2">
          {plans.map((plan) => (
            <li key={plan.id} className={`${cardClass} flex flex-col gap-2`}>
              <div className="flex items-start justify-between gap-2">
                <Link href={`/coach/templates/meal-plans/${plan.id}`} className="text-base font-semibold text-neutral-900 hover:underline">
                  {plan.name}
                </Link>
                <span className="shrink-0 rounded bg-neutral-100 px-2 py-0.5 text-xs text-neutral-700">
                  {plan.planType === 'macro' ? t('Macro-only') : t('Food-based')}
                </span>
              </div>
              <p className="text-sm text-neutral-700">
                {t('{0} · Updated {1}', plan.planType === 'macro' ? t('Targets per meal') : `${plan.mealCount} ${plan.mealCount === 1 ? t('meal') : t('meals')}`, new Date(plan.updatedAt).toLocaleDateString(t.locale, { month: 'short', day: 'numeric', year: 'numeric' }))}
              </p>
              <div className="mt-auto flex flex-wrap items-center gap-4">
                <Link href={`/coach/templates/meal-plans/${plan.id}`} className={linkClass}>
                  {t('Open|button')}
                </Link>
                <DuplicateTemplateButton id={plan.id} name={plan.name} />
                <DeleteTemplateButton id={plan.id} name={plan.name} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
