'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { copyFoodToMyFoods, createMyFood, searchFoodsAction } from '@/app/_actions/meal-plans';
import { buttonClass, inputClass, linkClass, secondaryButtonClass } from '@/components/styles';
import { MY_FOODS, SERVING_UNITS } from '@/lib/meal-plan/food-data';
import type { Food } from '@/lib/meal-plan/types';
import { useT } from '#language';

export type Categories = { all: number; mine: number; categories: { name: string; count: number }[] };

type Props = {
  // The meal a food is added to. Null when no meal is open for adding.
  targetMealName: string | null;
  categories: Categories;
  onAddFood: (food: Food) => void;
  // A food the coach just created or copied, so the builder can show it without a reload.
  onKnownFood: (food: Food) => void;
  onClose: () => void;
};

type EquivalentDraft = { qty: string; unit: string; note: string; grams: string };
type FoodDraft = {
  name: string;
  brand: string;
  foodType: string;
  flavor: string;
  servingAmount: string;
  servingUnit: string;
  kcal: string;
  protein: string;
  carbs: string;
  fat: string;
  fiber: string;
  link: string;
  notes: string;
  equivalents: EquivalentDraft[];
};

const BLANK: FoodDraft = {
  name: '',
  brand: '',
  foodType: '',
  flavor: '',
  servingAmount: '100',
  servingUnit: 'g',
  kcal: '',
  protein: '',
  carbs: '',
  fat: '',
  fiber: '',
  link: '',
  notes: '',
  equivalents: [],
};

function servingText(food: Food): string {
  return `${food.serving.amount} ${food.serving.unit}`;
}

// The Food Database: starter foods and the coach's own. A food is added to the open meal at its default serving.
export function FoodPanel({ targetMealName, categories, onAddFood, onKnownFood, onClose }: Props) {
  const t = useT();
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [foods, setFoods] = useState<Food[]>([]);
  // How many rows the server has returned for this search. A copied food is shown too, so it is not counted here.
  const [served, setServed] = useState(0);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState<FoodDraft>(BLANK);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const latest = useRef(0);

  const fetchPage = useCallback(
    async (offset: number, replace: boolean) => {
      const request = ++latest.current;
      setLoading(true);
      setError(null);
      const result = await searchFoodsAction({ q, category, offset });
      if (request !== latest.current) return;
      setLoading(false);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setTotal(result.total);
      setServed(offset + result.foods.length);
      setFoods((prev) => (replace ? result.foods : [...prev, ...result.foods]));
    },
    [q, category],
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchPage(0, true);
    }, 250);
    return () => clearTimeout(timer);
  }, [fetchPage]);

  function remember(food: Food) {
    onKnownFood(food);
    setFoods((prev) => [food, ...prev.filter((f) => f.id !== food.id)]);
  }

  async function copyToMine(food: Food) {
    setBusy(true);
    const result = await copyFoodToMyFoods(food.id);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    remember(result.food);
  }

  async function submitFood(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setDraftError(null);
    setBusy(true);
    const result = await createMyFood({
      ...draft,
      equivalents: draft.equivalents.map((e) => ({
        qty: e.qty,
        unit: e.unit,
        note: e.note,
        grams: e.grams.trim() === '' ? undefined : Number(e.grams),
      })),
    });
    setBusy(false);
    if (!result.ok) {
      setDraftError(result.error);
      return;
    }
    remember(result.food);
    setDraft(BLANK);
    setAdding(false);
  }

  const categoryOptions = [
    { value: '', label: t('All foods ({0})', categories.all) },
    { value: MY_FOODS, label: t('My Foods ({0})', categories.mine) },
    ...categories.categories.map((c) => ({ value: c.name, label: `${c.name} (${c.count})` })),
  ];

  return (
    <aside aria-label={t('Food Database')} className="flex h-full flex-col gap-3 rounded-lg border border-neutral-200 bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-neutral-900">{t('Food Database')}</h2>
        <button type="button" onClick={onClose} className={secondaryButtonClass} aria-label={t('Close the Food Database')}>
          ×
        </button>
      </div>

      <p className="text-sm text-neutral-700">
        {targetMealName ? (
          <>
            {t('Adding to')} <strong>{t(targetMealName)}</strong>.
          </>
        ) : (
          t('Open a meal to add foods to it.')
        )}
      </p>

      <label className="space-y-1 text-sm font-medium text-neutral-900">
        {t('Search')}
        <input
          type="search"
          value={q}
          onChange={(event) => setQ(event.target.value)}
          placeholder={t('Name or brand')}
          className={inputClass}
        />
      </label>

      <label className="space-y-1 text-sm font-medium text-neutral-900">
        {t('Category')}
        <select value={category} onChange={(event) => setCategory(event.target.value)} className={inputClass}>
          {categoryOptions.map((option) => (
            <option key={option.value} value={option.value}>
              {t(option.label)}
            </option>
          ))}
        </select>
      </label>

      {error ? (
        <p role="alert" className="text-sm text-red-700">
          {t(error)}
        </p>
      ) : null}

      <ul className="min-h-0 flex-1 space-y-2 overflow-y-auto" aria-live="polite">
        {foods.map((food) => (
          <li key={food.id} className="rounded-md border border-neutral-200 p-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate font-medium text-neutral-900">{food.name}</p>
                <p className="text-xs text-neutral-700">
                  {food.brand ? `${food.brand} · ` : ''}
                  {t(servingText(food))} · {Math.round(food.nutrition.kcal)} kcal · P {food.nutrition.protein} · C {food.nutrition.carbs} · F {food.nutrition.fat}
                </p>
              </div>
              <button
                type="button"
                className={secondaryButtonClass}
                disabled={!targetMealName}
                onClick={() => onAddFood(food)}
              >
                {t('Add')}
              </button>
            </div>
            {food.category !== MY_FOODS ? (
              <button type="button" onClick={() => copyToMine(food)} disabled={busy} className={`${linkClass} mt-2 text-xs`}>
                {t('Copy to My Foods to change its numbers')}
              </button>
            ) : null}
          </li>
        ))}
        {!loading && foods.length === 0 ? <li className="text-sm text-neutral-700">{t('No foods match.')}</li> : null}
        {loading ? <li className="text-sm text-neutral-700">{t('Searching…')}</li> : null}
      </ul>

      {served < total ? (
        <button type="button" className={secondaryButtonClass} onClick={() => void fetchPage(served, false)} disabled={loading}>
          {t('Load more ({0} left)', total - served)}
        </button>
      ) : null}

      <div className="border-t border-neutral-200 pt-3">
        {!adding ? (
          <button type="button" className={buttonClass} onClick={() => setAdding(true)}>
            {t('+ Add food to My Foods')}
          </button>
        ) : (
          <form onSubmit={submitFood} className="space-y-3" aria-label={t('Add food to My Foods')}>
            <h3 className="text-sm font-semibold text-neutral-900">{t('New food')}</h3>
            <label className="block space-y-1 text-sm font-medium text-neutral-900">
              {t('Name')}
              <input required value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className={inputClass} />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1 text-sm font-medium text-neutral-900">
                {t('Brand')}
                <input value={draft.brand} onChange={(e) => setDraft({ ...draft, brand: e.target.value })} className={inputClass} />
              </label>
              <label className="space-y-1 text-sm font-medium text-neutral-900">
                {t('Flavor or variety')}
                <input value={draft.flavor} onChange={(e) => setDraft({ ...draft, flavor: e.target.value })} className={inputClass} />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1 text-sm font-medium text-neutral-900">
                {t('Serving size')}
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={draft.servingAmount}
                  onChange={(e) => setDraft({ ...draft, servingAmount: e.target.value })}
                  className={inputClass}
                />
              </label>
              <label className="space-y-1 text-sm font-medium text-neutral-900">
                {t('Serving measurement')}
                <select value={draft.servingUnit} onChange={(e) => setDraft({ ...draft, servingUnit: e.target.value })} className={inputClass}>
                  {SERVING_UNITS.map((unit) => (
                    <option key={unit} value={unit}>
                      {unit}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ['kcal', 'Calories'],
                  ['protein', 'Protein (g)'],
                  ['carbs', 'Carbs (g)'],
                  ['fat', 'Fat (g)'],
                  ['fiber', 'Fiber (g)'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="space-y-1 text-sm font-medium text-neutral-900">
                  {label}
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={draft[key]}
                    onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
                    className={inputClass}
                  />
                </label>
              ))}
            </div>

            <fieldset className="space-y-2">
              <legend className="text-sm font-medium text-neutral-900">{t('Equivalents (for example, 1 scoop = 30 g)')}</legend>
              {draft.equivalents.map((eq, index) => (
                <div key={index} className="grid grid-cols-[4rem_1fr] gap-2">
                  <input
                    aria-label={t('Quantity')}
                    type="number"
                    min={0}
                    step="any"
                    value={eq.qty}
                    onChange={(e) => setEq(index, { qty: e.target.value })}
                    className={inputClass}
                  />
                  <input aria-label={t('Unit')} value={eq.unit} onChange={(e) => setEq(index, { unit: e.target.value })} className={inputClass} placeholder={t('scoop')} />
                  <input aria-label={t('Grams')} type="number" min={0} step="any" value={eq.grams} onChange={(e) => setEq(index, { grams: e.target.value })} className={inputClass} placeholder={t('grams')} />
                  <input aria-label={t('Note')} value={eq.note} onChange={(e) => setEq(index, { note: e.target.value })} className={inputClass} placeholder="= 30 g" />
                  <button type="button" className={`${linkClass} text-left text-sm`} onClick={() => removeEq(index)}>
                    {t('Remove equivalent')}
                  </button>
                </div>
              ))}
              {draft.equivalents.length < 20 ? (
                <button type="button" className={linkClass} onClick={() => setDraft({ ...draft, equivalents: [...draft.equivalents, { qty: '1', unit: '', note: '', grams: '' }] })}>
                  {t('+ Add equivalent')}
                </button>
              ) : null}
            </fieldset>

            <label className="block space-y-1 text-sm font-medium text-neutral-900">
              {t('Link')}
              <input type="url" value={draft.link} onChange={(e) => setDraft({ ...draft, link: e.target.value })} className={inputClass} />
            </label>

            {draftError ? (
              <p role="alert" className="text-sm text-red-700">
                {t(draftError)}
              </p>
            ) : null}
            <div className="flex gap-2">
              <button type="submit" className={buttonClass} disabled={busy}>
                {busy ? t('Saving…') : t('Save food')}
              </button>
              <button type="button" className={secondaryButtonClass} onClick={() => setAdding(false)}>
                {t('Cancel')}
              </button>
            </div>
          </form>
        )}
      </div>
    </aside>
  );

  function setEq(index: number, change: Partial<EquivalentDraft>) {
    setDraft((d) => ({ ...d, equivalents: d.equivalents.map((e, i) => (i === index ? { ...e, ...change } : e)) }));
  }

  function removeEq(index: number) {
    setDraft((d) => ({ ...d, equivalents: d.equivalents.filter((_, i) => i !== index) }));
  }
}
