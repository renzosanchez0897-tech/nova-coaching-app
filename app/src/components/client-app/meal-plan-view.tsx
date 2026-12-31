'use client';

import { useMemo, useOptimistic, useState, useTransition } from 'react';
import { setFoodEaten, setMealEaten } from '@/app/app/_actions/diet';
import { macroSplit, type MacroKey } from '@/lib/meal-plan/macro-split';
import { dayTotals, mealExtras, mealTicks, nextMealDone, sumFoods, type MealTicks, type PlanFood, type PlanMeal } from '@/lib/meal-plan-day';
import { BottomSheet } from './bottom-sheet';
import { Icon } from './icons';
import { useT } from '#language';

// The same macro colours as the coach's meal plan builder. Every use has a text label next to it.
const MACRO_COLOR: Record<MacroKey, string> = { protein: '#338ced', carbs: '#e76624', fat: '#00a888' };
const MACRO_LABEL: Record<MacroKey, string> = { protein: 'Protein', carbs: 'Carbs', fat: 'Fats' };

const focus = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand)]';
const kcal = (locale: string, n: number) => Math.round(n).toLocaleString(locale);
const grams = (locale: string, n: number) => (n >= 10 ? Math.round(n) : Math.round(n * 10) / 10).toLocaleString(locale);

type Tick = { ids: string[]; done: boolean };

// The letter on a food's tile: its first letter or digit, so "(cooked) White rice" shows W, not "(".
const initial = (name: string) => (/[\p{L}\p{N}]/u.exec(name)?.[0] ?? '•').toUpperCase();

// The meal plan's meals for one day. Each food has a circle to tick it as eaten; a meal's circle ticks or clears all its
// foods. Ticks show at once and save in the background; a tick that fails to save goes back and says why.
export function MealPlanView({ date, meals, ticked: saved, editable }: { date: string; meals: PlanMeal[]; ticked: string[]; editable: boolean }) {
  const t = useT();
  const base = useMemo(() => new Set(saved), [saved]);
  const [ticked, applyTick] = useOptimistic(base, (state: Set<string>, tick: Tick) => {
    const next = new Set(state);
    for (const id of tick.ids) {
      if (tick.done) next.add(id);
      else next.delete(id);
    }
    return next;
  });
  const [, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [openFood, setOpenFood] = useState<PlanFood | null>(null);

  function tickFood(food: PlanFood) {
    if (!editable) return;
    const done = !ticked.has(food.id);
    setError(null);
    startTransition(async () => {
      applyTick({ ids: [food.id], done });
      const result = await setFoodEaten(food.id, date, done);
      if (!result.ok) setError(result.error);
    });
  }

  function tickMeal(meal: PlanMeal, state: MealTicks['state']) {
    if (!editable || meal.foods.length === 0) return;
    const done = nextMealDone(state);
    setError(null);
    startTransition(async () => {
      applyTick({ ids: meal.foods.map((food) => food.id), done });
      const result = await setMealEaten(meal.id, date, done);
      if (!result.ok) setError(result.error);
    });
  }

  const totals = dayTotals(meals, ticked);

  return (
    <>
      {error ? (
        <p role="alert" className="client-card border-[color-mix(in_srgb,var(--bad-text)_40%,transparent)] p-4 text-sm font-semibold text-[var(--bad-text)]">
          {t(error)}
        </p>
      ) : null}
      {!editable ? (
        <p className="px-1 text-sm text-[var(--ink-3)]">{t('Meals can only be ticked from two days back to tomorrow.')}</p>
      ) : null}

      {meals.map((meal) => (
        <MealCard key={meal.id} meal={meal} ticked={ticked} editable={editable} onTickMeal={tickMeal} onTickFood={tickFood} onOpenFood={setOpenFood} />
      ))}

      <DailyTotal total={totals.total} eaten={totals.eaten.kcal} />

      <BottomSheet open={openFood !== null} onClose={() => setOpenFood(null)} eyebrow={t('Food')} title={openFood?.name ?? ''}>
        {openFood ? <FoodDetail food={openFood} eaten={ticked.has(openFood.id)} editable={editable} onTick={() => tickFood(openFood)} /> : null}
      </BottomSheet>
    </>
  );
}

export function CheckCircle({ state, size, label, disabled, onClick }: { state: MealTicks['state']; size: number; label: string; disabled: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      aria-pressed={state === 'all' ? true : state === 'some' ? 'mixed' : false}
      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full disabled:cursor-not-allowed ${focus}`}
    >
      <span
        aria-hidden="true"
        style={{ width: size, height: size }}
        className={`flex items-center justify-center rounded-full border-2 transition-colors duration-200 ${
          state === 'all'
            ? 'border-[var(--good)] bg-[var(--good)] text-[var(--card-solid)]'
            : state === 'some'
              ? 'border-[var(--good)] text-[var(--good)]'
              : `border-[var(--ink-3)] ${disabled ? 'opacity-50' : ''}`
        }`}
      >
        {state === 'all' ? <Icon name="check" size={Math.round(size * 0.62)} /> : null}
        {state === 'some' ? <span className="h-[3px] w-1/2 rounded-full bg-current" /> : null}
      </span>
    </button>
  );
}

function MealCard({
  meal,
  ticked,
  editable,
  onTickMeal,
  onTickFood,
  onOpenFood,
}: {
  meal: PlanMeal;
  ticked: ReadonlySet<string>;
  editable: boolean;
  onTickMeal: (meal: PlanMeal, state: MealTicks['state']) => void;
  onTickFood: (food: PlanFood) => void;
  onOpenFood: (food: PlanFood) => void;
}) {
  const t = useT();
  const ticks = mealTicks(meal, ticked);
  const total = sumFoods(meal.foods);
  const extras = mealExtras(meal.foods);
  const titleId = `meal-${meal.id}`;

  return (
    <section aria-labelledby={titleId} className="client-card overflow-hidden">
      <div className="flex items-center gap-3 py-3 pl-5 pr-2">
        <span className="client-tile-brand flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl">
          <Icon name="utensils" size={20} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id={titleId} className="truncate text-lg font-bold text-[var(--ink)]">
            {t(meal.name)}
          </h2>
          <p className="text-sm text-[var(--ink-3)]">
            {ticks.state === 'some' ? (
              <span className="font-semibold text-[var(--brand-text)]">
                {t('{0} of {1} eaten', ticks.eaten, ticks.total)}
              </span>
            ) : ticks.state === 'all' ? (
              <span className="font-semibold text-[var(--brand-text)]">{t('All eaten')}</span>
            ) : (
              `${meal.foods.length} ${meal.foods.length === 1 ? t('food') : t('foods')}`
            )}
            {` · ${kcal(t.locale, total.kcal)} kcal`}
          </p>
        </div>
        <CheckCircle
          state={ticks.state}
          size={30}
          disabled={!editable || meal.foods.length === 0}
          label={ticks.state === 'all' ? t('Untick all of {0}', t(meal.name)) : t('Mark all of {0} as eaten', t(meal.name))}
          onClick={() => onTickMeal(meal, ticks.state)}
        />
      </div>

      <ul className="divide-y divide-[var(--card-line)] border-t border-[var(--card-line)]">
        {meal.foods.map((food) => {
          const eaten = ticked.has(food.id);
          return (
            <li key={food.id} className="flex items-center gap-1 py-1.5 pl-2 pr-3">
              <CheckCircle
                state={eaten ? 'all' : 'none'}
                size={24}
                disabled={!editable}
                label={eaten ? t('Untick {0}', food.name) : t('Mark {0} as eaten', food.name)}
                onClick={() => onTickFood(food)}
              />
              <button type="button" data-view-ok onClick={() => onOpenFood(food)} className={`flex min-h-12 min-w-0 flex-1 items-center gap-3 rounded-xl px-1 text-left ${focus}`}>
                <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--track)] text-base font-bold text-[var(--ink-2)]">
                  {initial(food.name)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="mb-0.5 inline-block rounded-full bg-[var(--brand-tint)] px-2 py-0.5 text-xs font-semibold text-[var(--brand-text)]">{food.amount}</span>
                  <span className={`block truncate font-semibold ${eaten ? 'text-[var(--ink-3)] line-through' : 'text-[var(--ink)]'}`}>{food.name}</span>
                </span>
                <span className="sr-only">{t('Details')}</span>
                <Icon name="chevronRight" size={18} className="shrink-0 text-[var(--ink-3)]" />
              </button>
            </li>
          );
        })}
      </ul>

      <div className="space-y-2 border-t border-[var(--card-line)] p-4">
        <dl className="grid grid-cols-4 gap-2">
          <Tile label={t('Calories')} value={kcal(t.locale, total.kcal)} strong />
          <Tile label={t('Protein')} value={`${grams(t.locale, total.protein_g)} g`} />
          <Tile label={t('Carbs')} value={`${grams(t.locale, total.carbs_g)} g`} />
          <Tile label={t('Fats')} value={`${grams(t.locale, total.fat_g)} g`} />
        </dl>
        {extras.fiber_g !== null || extras.potassium_mg !== null || extras.sodium_mg !== null ? (
          <dl className="grid grid-cols-3 gap-2">
            {extras.fiber_g !== null ? <Tile label={t('Fiber')} value={`${grams(t.locale, extras.fiber_g)} g`} /> : null}
            {extras.potassium_mg !== null ? <Tile label={t('Potassium')} value={`${kcal(t.locale, extras.potassium_mg)} mg`} /> : null}
            {extras.sodium_mg !== null ? <Tile label={t('Sodium')} value={`${kcal(t.locale, extras.sodium_mg)} mg`} /> : null}
          </dl>
        ) : null}
      </div>
    </section>
  );
}

function Tile({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="min-w-0 rounded-xl bg-[color-mix(in_srgb,var(--ink)_5%,transparent)] px-1 py-2 text-center">
      <dt className="truncate text-[10px] font-bold uppercase tracking-[0.04em] text-[var(--ink-3)]">{label}</dt>
      <dd className={`truncate text-[15px] font-bold ${strong ? 'text-[var(--brand-text)]' : 'text-[var(--ink)]'}`}>{value}</dd>
    </div>
  );
}

function FoodDetail({ food, eaten, editable, onTick }: { food: PlanFood; eaten: boolean; editable: boolean; onTick: () => void }) {
  const t = useT();
  return (
    <div className="space-y-5">
      <div className="flex items-center gap-4">
        <span aria-hidden="true" className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-[var(--track)] text-2xl font-bold text-[var(--ink-2)]">
          {initial(food.name)}
        </span>
        <div className="min-w-0">
          <p className="text-sm text-[var(--ink-3)]">{t('Your coach set')}</p>
          <p className="text-xl font-bold text-[var(--ink)]">{food.amount}</p>
          {food.brand ? <p className="truncate text-sm text-[var(--ink-3)]">{food.brand}</p> : null}
        </div>
      </div>
      <dl className="grid grid-cols-2 gap-2">
        <Tile label={t('Calories')} value={`${kcal(t.locale, food.macros.kcal)} kcal`} strong />
        <Tile label={t('Protein')} value={`${grams(t.locale, food.macros.protein_g)} g`} />
        <Tile label={t('Carbs')} value={`${grams(t.locale, food.macros.carbs_g)} g`} />
        <Tile label={t('Fats')} value={`${grams(t.locale, food.macros.fat_g)} g`} />
        {food.fiber_g !== null ? <Tile label={t('Fiber')} value={`${grams(t.locale, food.fiber_g)} g`} /> : null}
        {food.sodium_mg !== null ? <Tile label={t('Sodium')} value={`${kcal(t.locale, food.sodium_mg)} mg`} /> : null}
        {food.potassium_mg !== null ? <Tile label={t('Potassium')} value={`${kcal(t.locale, food.potassium_mg)} mg`} /> : null}
      </dl>
      {editable ? (
        <button
          type="button"
          onClick={onTick}
          aria-pressed={eaten}
          className={`flex min-h-12 w-full items-center justify-center gap-2 rounded-full font-bold ${focus} ${
            eaten ? 'border border-[var(--card-line)] text-[var(--ink)] hover:bg-[var(--brand-tint)]' : 'bg-primary text-white'
          }`}
        >
          {eaten ? (
            <>
              {t('Eaten')} <Icon name="check" size={18} /> {t('· Undo')}
            </>
          ) : (
            <>
              <Icon name="check" size={18} /> {t('Mark as eaten')}
            </>
          )}
        </button>
      ) : (
        <p className="text-center text-sm text-[var(--ink-3)]">{t('Meals can only be ticked from two days back to tomorrow.')}</p>
      )}
    </div>
  );
}

// The day's total from every food in the plan, how much of it the ticked foods add up to, and how its calories split
// across protein, carbs and fat.
function DailyTotal({ total, eaten }: { total: { kcal: number; protein_g: number; carbs_g: number; fat_g: number }; eaten: number }) {
  const t = useT();
  const split = macroSplit({ kcal: total.kcal, protein: total.protein_g, carbs: total.carbs_g, fat: total.fat_g });
  const percent = total.kcal > 0 ? Math.min(100, Math.round((eaten / total.kcal) * 100)) : 0;
  const eatenText = t('{0} of {1} kcal eaten', kcal(t.locale, eaten), kcal(t.locale, total.kcal));

  return (
    <section aria-labelledby="daily-total-title" className="client-card overflow-hidden">
      <div className="bg-primary space-y-1 px-5 py-4 text-white">
        <h2 id="daily-total-title" className="flex items-baseline justify-between gap-3">
          <span className="text-sm font-semibold uppercase tracking-[0.16em] text-white/85">{t('Daily Total')}</span>
          <span className="text-2xl font-bold">{kcal(t.locale, total.kcal)} kcal</span>
        </h2>
        <p className="text-sm font-semibold text-white/90">
          {t('Protein {0} g · Carbs {1} g · Fats {2} g', grams(t.locale, total.protein_g), grams(t.locale, total.carbs_g), grams(t.locale, total.fat_g))}
        </p>
      </div>

      <div className="space-y-5 p-5">
        <div className="space-y-2">
          <p className="text-sm font-semibold text-[var(--ink-2)]">{t(eatenText)}</p>
          <div
            role="progressbar"
            aria-label={t('Calories eaten')}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            aria-valuetext={eatenText}
            className="h-2.5 overflow-hidden rounded-full bg-[var(--track)]"
          >
            <div className="h-full rounded-full bg-[var(--good)] transition-[width] duration-300" style={{ width: `${percent}%` }} />
          </div>
        </div>

        {total.kcal > 0 ? (
          <div className="space-y-3">
            <h3 className="client-label">{t('Macro split · by calories')}</h3>
            <div aria-hidden="true" className="flex h-3 gap-[2px] overflow-hidden rounded-[4px]">
              {split
                .filter((share) => share.pct > 0)
                .map((share) => (
                  <span key={share.key} className="h-full" style={{ width: `${share.pct}%`, background: MACRO_COLOR[share.key] }} />
                ))}
            </div>
            <ul className="space-y-1.5">
              {split.map((share) => (
                <li key={share.key} className="flex items-center gap-2 text-sm text-[var(--ink-2)]">
                  <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: MACRO_COLOR[share.key] }} />
                  <span>
                    <span className="font-semibold text-[var(--ink)]">{grams(t.locale, share.grams)}g</span> {t(MACRO_LABEL[share.key])} · {share.pct}%
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </section>
  );
}
