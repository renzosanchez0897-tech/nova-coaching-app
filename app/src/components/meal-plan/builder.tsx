'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { saveMealPlanTemplate } from '@/app/_actions/meal-plans';
import { buttonClass, cardClass, inputClass, linkClass, secondaryButtonClass, sectionTitleClass } from '@/components/styles';
import { type Categories, FoodPanel } from '@/components/meal-plan/food-panel';
import { MacroRings } from '@/components/meal-plan/macro-rings';
import {
  MAX_ALTERNATE_MENUS,
  MAX_MEALS,
  MAX_MENU_NAME,
  activeTargets,
  addAlternateMenu,
  addMeal,
  addTargetMeal,
  addTargetMeals,
  allocation,
  appendFood,
  applyAmountEdit,
  copyMeal,
  deleteMeal,
  lineTotals,
  mapLine,
  mapMeal,
  menuById,
  menuLabel,
  menuName,
  menuTotals,
  moveLine,
  moveMeal,
  percentTotalsOk,
  prepareForSave,
  removeAlternateMenu,
  removeLine,
  renameMenu,
  saveProblems,
  setGramsField,
  setLineUnit,
  setMealTarget,
  setPercentField,
  setTargetMealField,
  setTargetMode,
  unitOptions,
  withMenu,
  mealTotals,
} from '@/lib/meal-plan/doc';
import { NUTRIENT_GROUPS, NUTRIENTS, type NutrientKey } from '@/lib/meal-plan/nutrients';
import type { Food, FoodLine, Macro, MealPlanDocument, Meal, MealTarget, TargetMeal } from '@/lib/meal-plan/types';
import { useT } from '#language';

const LIST_PATH = '/coach/templates/meal-plans';
const UNDO_MS = 8000;

export type BuilderProps = {
  templateId: string | null;
  initialName: string;
  initialPlanType: 'food' | 'macro';
  initialDocument: MealPlanDocument;
  initialFoods: Food[];
  categories: Categories;
};

type Confirm = { title: string; body: string; confirmLabel: string; danger?: boolean; onConfirm: () => void };
type Undo = { text: string; before: MealPlanDocument };
type Status = { tone: 'idle' | 'ok' | 'error'; text: string };

const MACROS: Macro[] = ['protein', 'carbs', 'fat'];
const MACRO_LABEL: Record<Macro, string> = { protein: 'Protein', carbs: 'Carbs', fat: 'Fat' };

function numberFrom(value: string): number | null {
  if (value.trim() === '') return 0;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

// The meal plan builder. The document is kept in one state object, and every change is a pure function from
// lib/meal-plan/doc.ts, so the same rules that are tested there run here.
export function MealPlanBuilder(props: BuilderProps) {
  const tr = useT();
  const router = useRouter();
  const [id, setId] = useState<string | null>(props.templateId);
  const [name, setName] = useState(props.initialName);
  const [planType, setPlanType] = useState<'food' | 'macro'>(props.initialPlanType);
  const [doc, setDoc] = useState<MealPlanDocument>(props.initialDocument);
  const [foods, setFoods] = useState<Map<string, Food>>(() => new Map(props.initialFoods.map((f) => [f.id, f])));
  const [activeMenu, setActiveMenu] = useState('main');
  const [activeMealId, setActiveMealId] = useState<string>(props.initialDocument.mainMenu[0]?.id ?? '');
  const [panelOpen, setPanelOpen] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<Status>({ tone: 'idle', text: '' });
  const [undo, setUndo] = useState<Undo | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);

  // Leaving with unsaved changes asks first (in the app) and warns the browser (on a reload or a closed tab).
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  // The undo offer for an Auto Balance change goes away after a while.
  useEffect(() => {
    if (!undo) return;
    const timer = setTimeout(() => setUndo(null), UNDO_MS);
    return () => clearTimeout(timer);
  }, [undo]);

  const meals = menuById(doc, activeMenu) ?? doc.mainMenu;
  const mainLabel = menuLabel(doc, 'main');
  const activeMenuLabel = menuLabel(doc, activeMenu);
  const activeMeal: Meal | undefined = meals.find((m) => m.id === activeMealId) ?? meals[0];
  // A macro-only plan is set by its daily targets. A food-based plan has none: its totals are what its foods add up to.
  const targets = activeTargets(doc.targets);
  const totals = menuTotals(meals, foods);
  const mealScopes = useMemo(
    () => meals.map((meal, index) => ({ id: meal.id, label: meal.name.trim() || tr('Meal {0}', index + 1), totals: mealTotals(meal, foods) })),
    [meals, foods, tr],
  );
  const targetAllocation = useMemo(() => allocation(doc), [doc]);
  const activeTotals = activeMeal ? mealTotals(activeMeal, foods) : null;

  function commit(next: MealPlanDocument, undoText?: string, before?: MealPlanDocument) {
    setDoc(next);
    setDirty(true);
    setStatus({ tone: 'idle', text: '' });
    if (undoText && before) setUndo({ text: undoText, before });
  }

  function setMeals(next: Meal[]) {
    commit(withMenu(doc, activeMenu, next));
  }

  function switchMenu(menuId: string) {
    const next = menuById(doc, menuId) ?? doc.mainMenu;
    setActiveMenu(menuId);
    setActiveMealId(next[0]?.id ?? '');
  }

  /* ---------- Foods ---------- */

  function addFood(food: Food) {
    if (!activeMeal) return;
    rememberFood(food);
    commit(withMenu(doc, activeMenu, appendFood(meals, activeMeal.id, food)));
  }

  function rememberFood(food: Food) {
    setFoods((prev) => new Map(prev).set(food.id, food));
  }

  function changeAmount(lineId: string, value: string) {
    const n = numberFrom(value);
    if (n === null) return;
    // Auto Balance keeps the menu's protein, carbs and fat where they were before this change.
    const result = applyAmountEdit(meals, lineId, n, foods, totals, doc.autoBalance);
    commit(
      withMenu(doc, activeMenu, result.meals),
      result.changed.length ? `Auto Balance moved ${result.changed.length} other food${result.changed.length === 1 ? '' : 's'}.` : undefined,
      doc,
    );
  }

  function changeUnit(lineId: string, unit: string) {
    setMeals(mapLine(meals, lineId, (l) => setLineUnit(l, unit)));
  }

  /* ---------- Meals ---------- */

  function renameMeal(mealId: string, value: string) {
    setMeals(mapMeal(meals, mealId, (m) => ({ ...m, name: value })));
  }

  function addNewMeal() {
    const result = addMeal(meals);
    setMeals(result.meals);
    setActiveMealId(result.id);
  }

  // Copies the open meal with its foods, right after it, and opens the copy.
  function copyActiveMeal() {
    if (!activeMeal) return;
    const result = copyMeal(meals, activeMeal.id);
    if (!result.id) return;
    setMeals(result.meals);
    setActiveMealId(result.id);
    setStatus({ tone: 'ok', text: tr('Copied {0}. Rename the copy, then change its foods.', activeMeal.name.trim() || tr('the meal')) });
  }

  function askDeleteMeal(meal: Meal) {
    const remove = () => {
      const next = deleteMeal(meals, meal.id);
      setMeals(next);
      setActiveMealId(next[0]?.id ?? '');
      setConfirm(null);
    };
    if (meal.foods.length === 0) return remove();
    setConfirm({
      title: tr('Delete {0}?', meal.name),
      body: tr('{0} food{1} will be removed from this meal. This cannot be undone.', meal.foods.length, meal.foods.length === 1 ? '' : 's'),
      confirmLabel: 'Delete meal',
      danger: true,
      onConfirm: remove,
    });
  }

  /* ---------- Targets ---------- */

  function setPercent(field: 'kcal' | Macro, value: string) {
    const n = numberFrom(value);
    if (n === null) return;
    commit({ ...doc, targets: setPercentField(doc.targets, field, n) });
  }

  function setGrams(field: Macro, value: string) {
    const n = numberFrom(value);
    if (n === null) return;
    commit({ ...doc, targets: setGramsField(doc.targets, field, n) });
  }

  /* ---------- Alternate menus ---------- */

  function addMenu() {
    const result = addAlternateMenu(doc);
    const alt = result.doc.alternateMenus.find((a) => a.id === result.id);
    commit(result.doc);
    setActiveMenu(result.id);
    setActiveMealId(alt?.meals[0]?.id ?? '');
  }

  function askRemoveMenu(altId: string, label: string) {
    setConfirm({
      title: tr('Remove {0}?', label),
      body: tr('{0} and its foods will be removed. {1} is not changed.', label, mainLabel),
      confirmLabel: 'Remove menu',
      danger: true,
      onConfirm: () => {
        setDoc((d) => removeAlternateMenu(d, altId));
        setDirty(true);
        setActiveMenu('main');
        setActiveMealId(doc.mainMenu[0]?.id ?? '');
        setConfirm(null);
      },
    });
  }

  /* ---------- Plan type and macro-only targets ---------- */

  // Switching to macro-only gives the day three meal targets the first time. Switching back keeps them, unsaved.
  function changePlanType(next: 'food' | 'macro') {
    setPlanType(next);
    setDirty(true);
    if (next === 'macro' && !doc.targetMeals) setDoc(addTargetMeals(doc));
  }

  function updateTargetMeal(id: string, patch: Partial<MealTarget>) {
    const list = doc.targetMeals ?? [];
    commit({ ...doc, targetMeals: setTargetMealField(list, id, (t) => setMealTarget(t, patch)) });
  }

  function renameTargetMeal(id: string, value: string) {
    const list = doc.targetMeals ?? [];
    commit({ ...doc, targetMeals: list.map((t) => (t.id === id ? { ...t, name: value } : t)) });
  }

  function addTargetRow() {
    commit({ ...doc, targetMeals: addTargetMeal(doc.targetMeals ?? []) });
  }

  function removeTargetRow(id: string) {
    commit({ ...doc, targetMeals: (doc.targetMeals ?? []).filter((t) => t.id !== id) });
  }

  /* ---------- Notes and micronutrients ---------- */

  function setMicro(key: NutrientKey, value: string) {
    const micro = { ...doc.microTargets };
    if (value.trim() === '') delete micro[key];
    else {
      const n = numberFrom(value);
      if (n === null) return;
      micro[key] = n;
    }
    commit({ ...doc, microTargets: micro });
  }

  /* ---------- Save, discard, close ---------- */

  // Only a macro-only plan keeps its meal targets. A food-based plan saves without them.
  function documentForSave(): MealPlanDocument {
    return { ...doc, targetMeals: planType === 'macro' ? doc.targetMeals : null };
  }

  async function save() {
    const out = documentForSave();
    const problems = saveProblems(name, planType, out);
    if (problems.length) {
      setStatus({ tone: 'error', text: tr(problems[0].message) });
      return;
    }
    setSaving(true);
    const result = await saveMealPlanTemplate({ id, name: name.trim(), planType, document: prepareForSave(out) });
    setSaving(false);
    if (!result.ok) {
      setStatus({ tone: 'error', text: tr(result.error) });
      return;
    }
    setDirty(false);
    setStatus({ tone: 'ok', text: tr('Saved.') });
    if (id === null) {
      setId(result.id);
      router.replace(`${LIST_PATH}/${result.id}`);
    }
  }

  function askClose() {
    if (!dirty) {
      router.push(LIST_PATH);
      return;
    }
    setConfirm({
      title: tr('Discard changes?'),
      body: tr('Your changes since the last save will be lost.'),
      confirmLabel: 'Discard changes',
      danger: true,
      onConfirm: () => {
        setConfirm(null);
        router.push(LIST_PATH);
      },
    });
  }

  const problemCount = saveProblems(name, planType, documentForSave()).length;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-64 flex-1 space-y-2">
          <Link href={LIST_PATH} className={linkClass}>
            {tr('← Meal plan templates')}
          </Link>
          <label className="block space-y-1 text-sm font-medium text-neutral-900">
            {tr('Plan name')}
            <input
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                setDirty(true);
              }}
              maxLength={80}
              className={`${inputClass} text-lg font-semibold`}
              aria-describedby="plan-name-help"
            />
          </label>
          <p id="plan-name-help" className="text-xs text-neutral-700">
            {tr('Up to 80 characters. Clients see this name.')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="space-y-1 text-sm font-medium text-neutral-900">
            {tr('Plan type')}
            <select value={planType} onChange={(event) => changePlanType(event.target.value as 'food' | 'macro')} className={inputClass}>
              <option value="food">{tr('Food-based (menus of foods)')}</option>
              <option value="macro">{tr('Macro-only (targets per meal)')}</option>
            </select>
          </label>
          <button type="button" className={secondaryButtonClass} aria-pressed={panelOpen} onClick={() => setPanelOpen((open) => !open)}>
            {panelOpen ? tr('Hide Food Database') : tr('Food Database')}
          </button>
          <button type="button" className={buttonClass} onClick={save} disabled={saving}>
            {saving ? tr('Saving…') : tr('Save')}
          </button>
          <button type="button" className={secondaryButtonClass} onClick={askClose} aria-label={tr('Close the builder')}>
            ×
          </button>
        </div>
      </header>

      <div role="status" aria-live="polite" className="min-h-5 text-sm">
        {status.tone === 'error' ? (
          <p className="text-red-700">{tr(status.text)}</p>
        ) : status.tone === 'ok' ? (
          <p className="text-green-800">{tr(status.text)}</p>
        ) : dirty ? (
          <p className="text-neutral-700">
            {tr('Unsaved changes{0}.', problemCount > 0 ? tr(' · {0} thing{1} to fix before saving', problemCount, problemCount === 1 ? '' : 's') : '')}
          </p>
        ) : null}
      </div>

      <div className={panelOpen ? 'grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]' : 'space-y-6'}>
        <div className="min-w-0 space-y-6">
          {/* Daily targets: only a macro-only plan is set by them. */}
          {planType === 'macro' ? (
          <section className={`${cardClass} space-y-4`} aria-labelledby="targets-title">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="targets-title" className={sectionTitleClass}>
                {tr('Daily targets')}
              </h2>
              <div role="radiogroup" aria-label={tr('Enter targets as')} className="inline-flex rounded-md border border-neutral-300">
                {(['grams', 'percent'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    role="radio"
                    aria-checked={doc.targets.mode === mode}
                    onClick={() => commit({ ...doc, targets: setTargetMode(doc.targets, mode) })}
                    className={`px-3 py-1.5 text-sm ${doc.targets.mode === mode ? 'bg-primary text-white' : 'text-neutral-900'}`}
                  >
                    {mode === 'grams' ? tr('Grams') : tr('Percent')}
                  </button>
                ))}
              </div>
            </div>

            {doc.targets.mode === 'percent' ? (
              <div className="grid gap-3 sm:grid-cols-4">
                <label className="space-y-1 text-sm font-medium text-neutral-900">
                  {tr('Calories')}
                  <input type="number" min={0} value={doc.targets.percent.kcal} onChange={(e) => setPercent('kcal', e.target.value)} className={inputClass} />
                </label>
                {MACROS.map((m) => (
                  <label key={m} className="space-y-1 text-sm font-medium text-neutral-900">
                    {tr('{0} % of calories', tr(MACRO_LABEL[m]))}
                    <input type="number" min={0} max={100} value={doc.targets.percent[m]} onChange={(e) => setPercent(m, e.target.value)} className={inputClass} />
                    <span className="block text-xs font-normal text-neutral-700">= {targets[m]} g</span>
                  </label>
                ))}
                {!percentTotalsOk(doc.targets) ? (
                  <p className="text-sm text-red-700 sm:col-span-4">{tr('Protein, carbs and fat must add up to 100%. They add up to {0}%.', doc.targets.percent.protein + doc.targets.percent.carbs + doc.targets.percent.fat)}</p>
                ) : null}
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-4">
                {MACROS.map((m) => (
                  <label key={m} className="space-y-1 text-sm font-medium text-neutral-900">
                    {tr(MACRO_LABEL[m])} (g)
                    <input type="number" min={0} value={doc.targets.grams[m]} onChange={(e) => setGrams(m, e.target.value)} className={inputClass} />
                  </label>
                ))}
                <p className="self-end text-sm text-neutral-700">
                  {tr('That is {0} kcal ({1}P · {2}C · {3}F).', Math.round(targets.kcal), doc.targets.grams.protein, doc.targets.grams.carbs, doc.targets.grams.fat)}
                </p>
              </div>
            )}
          </section>
          ) : null}

          {planType === 'food' ? (
            <>
              {/* Menus: one template can hold several diets, e.g. "Training days" and "Rest days". */}
              <section className="space-y-3" aria-labelledby="menus-title">
                <h2 id="menus-title" className="sr-only">
                  {tr('Menus')}
                </h2>
                <div className="flex flex-wrap items-center gap-2" role="group" aria-label={tr('Menus')}>
                  <button type="button" aria-pressed={activeMenu === 'main'} onClick={() => switchMenu('main')} className={activeMenu === 'main' ? buttonClass : secondaryButtonClass}>
                    {tr(mainLabel)}
                  </button>
                  {doc.alternateMenus.map((alt) => {
                    const label = menuLabel(doc, alt.id);
                    return (
                      <span key={alt.id} className="inline-flex items-center gap-1">
                        <button type="button" aria-pressed={activeMenu === alt.id} onClick={() => switchMenu(alt.id)} className={activeMenu === alt.id ? buttonClass : secondaryButtonClass}>
                          {label}
                        </button>
                        <button type="button" className={`${linkClass} text-sm`} onClick={() => askRemoveMenu(alt.id, label)}>
                          {tr('Remove {0}', label)}
                        </button>
                      </span>
                    );
                  })}
                  {doc.alternateMenus.length < MAX_ALTERNATE_MENUS ? (
                    <button type="button" className={secondaryButtonClass} onClick={addMenu}>
                      {tr('+ Add alternate menu')}
                    </button>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
                  <label className="w-full max-w-sm space-y-1 text-sm font-medium text-neutral-900">
                    {tr('Menu name')}
                    <input
                      value={menuName(doc, activeMenu)}
                      maxLength={MAX_MENU_NAME}
                      placeholder={tr('e.g. Training days')}
                      onChange={(e) => commit(renameMenu(doc, activeMenu, e.target.value))}
                      className={inputClass}
                    />
                  </label>
                  <p className="pb-2 text-sm text-neutral-700">
                    {activeMenu !== 'main'
                      ? tr("{0} started as a copy of {1}. Changes here don't touch {2}.", tr(activeMenuLabel), tr(mainLabel), tr(mainLabel))
                      : doc.alternateMenus.length > 0
                        ? tr('Copying this plan to a client gives them all menus: {0}.', [mainLabel, ...doc.alternateMenus.map((alternate) => alternate.name.trim() || 'Untitled')].join(', '))
                        : null}
                  </p>
                </div>
              </section>

              {/* Diet totals */}
              <MacroRings day={totals} meals={mealScopes} menuLabel={activeMenuLabel} />

              {/* Meals and foods */}
              <section className={`${cardClass} space-y-4`} aria-labelledby="meals-title">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 id="meals-title" className={sectionTitleClass}>
                    {tr('Meals')}
                  </h2>
                  <label className="inline-flex items-center gap-2 text-sm text-neutral-900">
                    <input type="checkbox" checked={doc.autoBalance} onChange={(e) => commit({ ...doc, autoBalance: e.target.checked })} />
                    {tr("Auto Balance: other foods adjust to keep the day's protein, carbs and fat when you change one amount")}
                  </label>
                </div>

                <div role="tablist" aria-label={tr('Meals')} className="flex flex-wrap gap-2">
                  {meals.map((meal, index) => (
                    <button
                      key={meal.id}
                      type="button"
                      role="tab"
                      aria-selected={activeMeal?.id === meal.id}
                      onClick={() => setActiveMealId(meal.id)}
                      className={activeMeal?.id === meal.id ? buttonClass : secondaryButtonClass}
                    >
                      {index + 1}. {meal.name || tr('Untitled')}
                    </button>
                  ))}
                  <button type="button" className={secondaryButtonClass} onClick={addNewMeal} disabled={meals.length >= MAX_MEALS}>
                    {tr('+ Add meal')}
                  </button>
                </div>

                {activeMeal ? (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-end justify-between gap-2">
                      <label className="space-y-1 text-sm font-medium text-neutral-900">
                        {tr('Meal name')}
                        <input value={activeMeal.name} onChange={(e) => renameMeal(activeMeal.id, e.target.value)} maxLength={80} className={inputClass} />
                      </label>
                      <div className="flex flex-wrap gap-2">
                        <button type="button" className={secondaryButtonClass} onClick={() => setMeals(moveMeal(meals, activeMeal.id, -1))}>
                          {tr('Move meal up')}
                        </button>
                        <button type="button" className={secondaryButtonClass} onClick={() => setMeals(moveMeal(meals, activeMeal.id, 1))}>
                          {tr('Move meal down')}
                        </button>
                        <button
                          type="button"
                          className={secondaryButtonClass}
                          onClick={copyActiveMeal}
                          disabled={meals.length >= MAX_MEALS}
                          title={meals.length >= MAX_MEALS ? tr('A plan holds up to {0} meals.', MAX_MEALS) : undefined}
                        >
                          {tr('Copy meal')}
                        </button>
                        <button type="button" className={secondaryButtonClass} onClick={() => askDeleteMeal(activeMeal)}>
                          {tr('Delete meal')}
                        </button>
                      </div>
                    </div>

                    <div className="relative overflow-x-auto">
                      <table className="w-full min-w-[40rem] text-left text-sm">
                        <caption className="sr-only">{tr('Foods in {0}', activeMeal.name)}</caption>
                        <thead className="text-neutral-700">
                          <tr>
                            <th scope="col" className="py-2 pr-2 font-medium">{tr('Food')}</th>
                            <th scope="col" className="py-2 pr-2 font-medium">{tr('Amount')}</th>
                            <th scope="col" className="py-2 pr-2 font-medium">{tr('Unit')}</th>
                            <th scope="col" className="py-2 pr-2 font-medium">kcal</th>
                            <th scope="col" className="py-2 pr-2 font-medium">P</th>
                            <th scope="col" className="py-2 pr-2 font-medium">C</th>
                            <th scope="col" className="py-2 pr-2 font-medium">F</th>
                            <th scope="col" className="py-2 font-medium"><span className="sr-only">{tr('Actions')}</span></th>
                          </tr>
                        </thead>
                        <tbody>
                          {activeMeal.foods.length === 0 ? (
                            <tr>
                              <td colSpan={8} className="py-3 text-neutral-700">
                                {tr('No foods in this meal yet. Open the Food Database to add one.')}
                              </td>
                            </tr>
                          ) : null}
                          {activeMeal.foods.map((line, index) => (
                            <FoodRow
                              key={line.id}
                              line={line}
                              food={line.foodId ? foods.get(line.foodId) : undefined}
                              byId={foods}
                              isFirst={index === 0}
                              isLast={index === activeMeal.foods.length - 1}
                              onAmount={(value) => changeAmount(line.id, value)}
                              onUnit={(unit) => changeUnit(line.id, unit)}
                              onUp={() => setMeals(moveLine(meals, line.id, -1))}
                              onDown={() => setMeals(moveLine(meals, line.id, 1))}
                              onRemove={() => setMeals(removeLine(meals, line.id))}
                            />
                          ))}
                          <tr className="border-t border-neutral-300 font-medium text-neutral-900">
                            <th scope="row" className="py-2 pr-2 text-left">{tr('Meal total')}</th>
                            <td />
                            <td />
                            <td className="py-2 pr-2">{activeTotals ? Math.round(activeTotals.kcal) : 0}</td>
                            <td className="py-2 pr-2">{activeTotals ? round1(activeTotals.protein) : 0}</td>
                            <td className="py-2 pr-2">{activeTotals ? round1(activeTotals.carbs) : 0}</td>
                            <td className="py-2 pr-2">{activeTotals ? round1(activeTotals.fat) : 0}</td>
                            <td />
                          </tr>
                        </tbody>
                      </table>
                    </div>

                    <button type="button" className={buttonClass} onClick={() => setPanelOpen(true)}>
                      {tr('+ Add food to {0}', activeMeal.name)}
                    </button>
                  </div>
                ) : (
                  <p className="text-neutral-700">{tr('Add a meal to start the menu.')}</p>
                )}
              </section>
            </>
          ) : (
            <MacroTargets
              list={doc.targetMeals ?? []}
              allocation={targetAllocation}
              onChange={updateTargetMeal}
              onRename={renameTargetMeal}
              onAdd={addTargetRow}
              onRemove={removeTargetRow}
            />
          )}

          {/* Notes */}
          <section className={`${cardClass} space-y-4`} aria-labelledby="notes-title">
            <h2 id="notes-title" className={sectionTitleClass}>
              {tr('Description and instructions')}
            </h2>
            <label className="block space-y-1 text-sm font-medium text-neutral-900">
              {tr('Description')}
              <textarea rows={3} maxLength={20000} value={doc.description} onChange={(e) => commit({ ...doc, description: e.target.value })} className={inputClass} />
            </label>
            <label className="block space-y-1 text-sm font-medium text-neutral-900">
              {tr('Instructions for the client')}
              <textarea rows={4} maxLength={20000} value={doc.instructions} onChange={(e) => commit({ ...doc, instructions: e.target.value })} className={inputClass} />
            </label>
            <p className="text-xs text-neutral-700">{tr('Plain text. Line breaks are kept.')}</p>
          </section>

          {/* Micronutrient targets */}
          <section className={`${cardClass} space-y-3`} aria-labelledby="micro-title">
            <h2 id="micro-title" className={sectionTitleClass}>
              {tr('Micronutrient targets')}
            </h2>
            <p className="text-sm text-neutral-700">{tr('Leave a box empty for no target. Each nutrient is measured in the unit shown.')}</p>
            {Object.entries(NUTRIENT_GROUPS).map(([group, keys]) => (
              <details key={group} className="rounded-md border border-neutral-200 p-3">
                <summary className="cursor-pointer font-medium text-neutral-900">
                  {tr(group)} ({keys.length})
                </summary>
                <div className="mt-3 grid gap-2 sm:grid-cols-3">
                  {keys.map((key) => (
                    <label key={key} className="space-y-1 text-sm text-neutral-900">
                      {tr(NUTRIENTS[key].label)} ({NUTRIENTS[key].unit})
                      <input
                        type="number"
                        min={0}
                        step="any"
                        value={doc.microTargets[key] ?? ''}
                        onChange={(e) => setMicro(key, e.target.value)}
                        className={inputClass}
                      />
                    </label>
                  ))}
                </div>
              </details>
            ))}
          </section>
        </div>

        {panelOpen ? (
          <div className="lg:sticky lg:top-24 lg:self-start">
            <FoodPanel
              targetMealName={planType === 'food' && activeMeal ? activeMeal.name : null}
              categories={props.categories}
              onAddFood={addFood}
              onKnownFood={rememberFood}
              onClose={() => setPanelOpen(false)}
            />
          </div>
        ) : null}
      </div>

      {undo ? (
        <div role="status" className="fixed bottom-4 left-1/2 z-40 flex -translate-x-1/2 items-center gap-4 rounded-lg bg-neutral-900 px-4 py-3 text-sm text-white shadow-lg">
          <span>{tr(undo.text)}</span>
          <button
            type="button"
            className="font-semibold underline"
            onClick={() => {
              setDoc(undo.before);
              setUndo(null);
            }}
          >
            {tr('Undo')}
          </button>
        </div>
      ) : null}

      {confirm ? <ConfirmDialog confirm={confirm} onCancel={() => setConfirm(null)} /> : null}
    </div>
  );
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

type FoodRowProps = {
  line: FoodLine;
  food: Food | undefined;
  byId: Map<string, Food>;
  isFirst: boolean;
  isLast: boolean;
  onAmount: (value: string) => void;
  onUnit: (unit: string) => void;
  onUp: () => void;
  onDown: () => void;
  onRemove: () => void;
};

function FoodRow({ line, food, byId, isFirst, isLast, onAmount, onUnit, onUp, onDown, onRemove }: FoodRowProps) {
  const tr = useT();
  const n = food ? lineTotals(line, byId) : null;
  const options = food ? [...new Set([line.unit, ...unitOptions(food)])] : [line.unit];
  const label = food ? food.name : line.name || 'Food no longer available';
  return (
    <tr className="border-t border-neutral-200 align-middle">
      <th scope="row" className="py-2 pr-2 text-left font-medium text-neutral-900">
        <span className="block">{label}</span>
        {food?.brand ? <span className="block text-xs font-normal text-neutral-700">{food.brand}</span> : null}
      </th>
      <td className="py-2 pr-2">
        <label className="sr-only" htmlFor={`amount-${line.id}`}>
          {tr('Amount of {0}', label)}
        </label>
        <input
          id={`amount-${line.id}`}
          type="number"
          min={0}
          step="any"
          value={line.amount}
          onChange={(e) => onAmount(e.target.value)}
          className={`${inputClass} w-24`}
        />
      </td>
      <td className="py-2 pr-2">
        <label className="sr-only" htmlFor={`unit-${line.id}`}>
          {tr('Unit for {0}', label)}
        </label>
        <select id={`unit-${line.id}`} value={line.unit} onChange={(e) => onUnit(e.target.value)} className={inputClass}>
          {options.map((u) => (
            <option key={u} value={u}>
              {u}
            </option>
          ))}
        </select>
      </td>
      <td className="py-2 pr-2">{n ? Math.round(n.kcal) : '–'}</td>
      <td className="py-2 pr-2">{n ? round1(n.protein) : '–'}</td>
      <td className="py-2 pr-2">{n ? round1(n.carbs) : '–'}</td>
      <td className="py-2 pr-2">{n ? round1(n.fat) : '–'}</td>
      <td className="py-2">
        <div className="flex flex-wrap items-center gap-1">
          <button type="button" className={secondaryButtonClass} onClick={onUp} disabled={isFirst} aria-label={tr('Move {0} up', label)}>
            ↑
          </button>
          <button type="button" className={secondaryButtonClass} onClick={onDown} disabled={isLast} aria-label={tr('Move {0} down', label)}>
            ↓
          </button>
          <button type="button" className={`${linkClass} min-h-11 px-1 text-sm`} onClick={onRemove} aria-label={tr('Remove {0}', label)}>
            {tr('Remove')}
          </button>
        </div>
      </td>
    </tr>
  );
}

type MacroProps = {
  list: TargetMeal[];
  allocation: ReturnType<typeof allocation>;
  onChange: (id: string, patch: Partial<MealTarget>) => void;
  onRename: (id: string, value: string) => void;
  onAdd: () => void;
  onRemove: (id: string) => void;
};

// Macro-only plans: the day's targets are shared out to meals by calories, and each meal's grams follow from its split.
function MacroTargets({ list, allocation: result, onChange, onRename, onAdd, onRemove }: MacroProps) {
  const tr = useT();
  return (
    <section className={`${cardClass} space-y-4`} aria-labelledby="macro-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="macro-title" className={sectionTitleClass}>
          {tr('Meal targets')}
        </h2>
        <button type="button" className={secondaryButtonClass} onClick={onAdd} disabled={list.length >= 12}>
          {tr('+ Add meal target')}
        </button>
      </div>
      <p className="text-sm text-neutral-700">{tr("Set each meal's share of the day's calories. A meal that fills the rest is marked Auto-fill.")}</p>
      <div className="relative overflow-x-auto">
        <table className="w-full min-w-[44rem] text-left text-sm">
          <caption className="sr-only">{tr('Meal targets')}</caption>
          <thead className="text-neutral-700">
            <tr>
              <th scope="col" className="py-2 pr-2 font-medium">{tr('Meal')}</th>
              <th scope="col" className="py-2 pr-2 font-medium">{tr('Share of calories (%)')}</th>
              <th scope="col" className="py-2 pr-2 font-medium">{tr('Auto-fill rest')}</th>
              <th scope="col" className="py-2 pr-2 font-medium">{tr('Protein %')}</th>
              <th scope="col" className="py-2 pr-2 font-medium">{tr('Carbs %')}</th>
              <th scope="col" className="py-2 pr-2 font-medium">{tr('Fat %')}</th>
              <th scope="col" className="py-2 font-medium"><span className="sr-only">{tr('Actions')}</span></th>
            </tr>
          </thead>
          <tbody>
            {list.map((t) => (
              <tr key={t.id} className="border-t border-neutral-200">
                <td className="py-2 pr-2">
                  <label className="sr-only" htmlFor={`tm-name-${t.id}`}>{tr('Meal name')}</label>
                  <input id={`tm-name-${t.id}`} value={t.name} onChange={(e) => onRename(t.id, e.target.value)} className={inputClass} />
                </td>
                <td className="py-2 pr-2">
                  <label className="sr-only" htmlFor={`tm-share-${t.id}`}>{tr('Share of calories')}</label>
                  <input id={`tm-share-${t.id}`} type="number" min={0} max={100} step="any" value={t.target.sharePct} onChange={(e) => onChange(t.id, { sharePct: Number(e.target.value) || 0 })} className={`${inputClass} w-24`} />
                </td>
                <td className="py-2 pr-2">
                  <input type="checkbox" aria-label={tr('Auto-fill {0}', t.name)} checked={t.target.autoFill} onChange={(e) => onChange(t.id, { autoFill: e.target.checked })} />
                </td>
                {MACROS.map((m) => (
                  <td key={m} className="py-2 pr-2">
                    <label className="sr-only" htmlFor={`tm-${m}-${t.id}`}>{tr('{0} share', tr(MACRO_LABEL[m]))}</label>
                    <input
                      id={`tm-${m}-${t.id}`}
                      type="number"
                      min={0}
                      max={100}
                      step="any"
                      value={t.target.splitPct[m]}
                      onChange={(e) => onChange(t.id, { splitPct: { ...t.target.splitPct, [m]: Number(e.target.value) || 0 } })}
                      className={`${inputClass} w-20`}
                    />
                  </td>
                ))}
                <td className="py-2">
                  <button type="button" className={`${linkClass} text-sm`} onClick={() => onRemove(t.id)}>
                    {tr('Remove {0}', t.name)}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {result ? (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold text-neutral-900">{tr("Each meal's share of the day")}</h3>
          <ul className="grid gap-2 sm:grid-cols-3">
            {result.rows.map((row) => (
              <li key={row.id} className="rounded-md border border-neutral-200 p-3 text-sm">
                <p className="font-medium text-neutral-900">{row.name}</p>
                <p className="text-neutral-700">{Math.round(row.kcal)} kcal</p>
                <p className="text-neutral-700">
                  {round1(row.g.protein)} P · {round1(row.g.carbs)} C · {round1(row.g.fat)} F (g)
                </p>
              </li>
            ))}
          </ul>
          {!result.matches ? <p className="text-sm text-red-700">{tr("The meals do not add up to the day's targets. Adjust the shares or the auto-fill meal.")}</p> : null}
        </div>
      ) : null}
    </section>
  );
}

function ConfirmDialog({ confirm, onCancel }: { confirm: Confirm; onCancel: () => void }) {
  const tr = useT();
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="confirm-title" className="w-full max-w-md rounded-lg bg-white p-5 shadow-xl">
        <h2 id="confirm-title" className="text-lg font-semibold text-neutral-900">
          {tr(confirm.title)}
        </h2>
        <p className="mt-2 text-sm text-neutral-700">{tr(confirm.body)}</p>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" className={secondaryButtonClass} onClick={onCancel} autoFocus>
            {tr('Keep editing')}
          </button>
          <button type="button" className={buttonClass} onClick={confirm.onConfirm}>
            {tr(confirm.confirmLabel)}
          </button>
        </div>
      </div>
    </div>
  );
}
