import Link from 'next/link';
import { MealCompleteButton } from '@/components/diet/meal-complete-button';
import { ProgressRing } from '@/components/diet/progress-ring';
import { cardClass, linkClass, sectionTitleClass } from '@/components/styles';
import type { DayDiet } from '@/lib/client-diet';
import { mealsProgress } from '@/lib/diet';
import { useT } from '#language';

// The day plan on Today, the first card the client sees: the calories eaten against the coach's target, and the meals to
// tick off. The Diet page has the full macros and each meal's foods.
export function DietDayCard({ date, diet }: { date: string; diet: DayDiet }) {
  const t = useT();
  const { target, meals, eaten, doneCount, status, kcalPercent, over, editable } = diet;
  const statusText =
    status.kind === 'left' ? t('{0} kcal left', status.amount) : status.kind === 'over' ? t('{0} kcal over', status.amount) : status.kind === 'reached' ? t('Target reached') : t('No calorie target yet');

  return (
    <section className={`${cardClass} space-y-4`} aria-labelledby="diet-day-title">
      <div className="flex items-center justify-between gap-3">
        <h2 id="diet-day-title" className={sectionTitleClass}>
          {t("Today's diet")}
        </h2>
        <Link href={`/app/diet?date=${date}`} className={`${linkClass} text-sm`}>
          {t('Full diet plan')}
        </Link>
      </div>

      {target === null ? (
        <p className="text-sm text-neutral-700">{t('Your coach has not set a diet plan yet.')}</p>
      ) : (
        <div className="flex items-center gap-4">
          <ProgressRing
            percent={kcalPercent}
            size={96}
            stroke={8}
            over={over}
            label={t('{0} of {1} kcal eaten', Math.round(eaten.kcal), target.kcal)}
          >
            <span className="font-serif text-xl font-medium text-neutral-900">{Math.round(eaten.kcal)}</span>
            <span className="text-[11px] text-neutral-600">{t('of {0}', target.kcal)}</span>
          </ProgressRing>
          <div className="space-y-1">
            <p className={`text-sm font-medium ${over ? 'text-warn' : 'text-neutral-800'}`}>{t(statusText)}</p>
            <p className="text-xs text-neutral-600">{t(mealsProgress(doneCount, meals.length))}</p>
          </div>
        </div>
      )}

      {meals.length > 0 ? (
        <ul className="space-y-2">
          {meals.map((meal) => (
            <li
              key={meal.id}
              className={`flex items-center gap-3 rounded-md border p-3 ${meal.done ? 'border-accent bg-accent-soft' : 'border-neutral-200 bg-white'}`}
            >
              <div className="min-w-0 flex-1">
                <p className="font-medium text-neutral-900">{t(meal.name)}</p>
                <p className="text-sm text-neutral-700">{Math.round(meal.macros.kcal)} kcal</p>
              </div>
              <MealCompleteButton mealId={meal.id} mealName={t(meal.name)} logDate={date} done={meal.done} editable={editable} />
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
