import { describe, expect, it } from 'vitest';
import {
  activeTargets,
  addAlternateMenu,
  addMeal,
  addTargetMeals,
  allocation,
  appendFood,
  applyAmountEdit,
  barPercent,
  copyMeal,
  copyName,
  deleteMeal,
  distribution,
  emptyDocument,
  fillLine,
  foodsById,
  formatProgress,
  MAX_PLAN_NAME,
  menuLabel,
  menuName,
  menuTotals,
  moveLine,
  moveLineToMeal,
  moveMeal,
  percentTotalsOk,
  prepareForSave,
  removeAlternateMenu,
  renameMenu,
  saveProblems,
  setGramsField,
  setLineOverride,
  setPercentField,
  setTargetMode,
  unitOptions,
} from '@/lib/meal-plan/doc';
import { parseDocument, foodIdsIn } from '@/lib/meal-plan/parse';
import type { Food, FoodLine, MealPlanDocument } from '@/lib/meal-plan/types';

function food(id: string, kcal: number, protein: number, carbs: number, fat: number, unit = 'g', amount = 100): Food {
  return {
    id,
    name: `Food ${id}`,
    category: 'Other',
    serving: { amount, unit, grams: unit === 'g' ? amount : undefined },
    equivalents: [],
    nutrition: { kcal, protein, carbs, fat, micros: {} },
  };
}

describe('a new template', () => {
  it('starts with four empty meals and 2000 kcal at 30/40/30', () => {
    const doc = emptyDocument();
    expect(doc.mainMenu.map((m) => m.name)).toEqual(['Breakfast', 'Lunch', 'Dinner', 'Snack']);
    expect(doc.mainMenu.every((m) => m.foods.length === 0)).toBe(true);
    expect(activeTargets(doc.targets)).toEqual({ kcal: 2000, protein: 150, carbs: 199, fat: 67 });
    expect(doc.autoBalance).toBe(false);
    expect(doc.targetMeals).toBeNull();
  });
});

describe('daily targets', () => {
  it('switching modes and back changes nothing', () => {
    const start = emptyDocument().targets;
    const round = setTargetMode(setTargetMode(setTargetMode(start, 'grams'), 'percent'), 'percent');
    expect(round).toEqual(start);
    expect(round.percent).toEqual({ kcal: 2000, protein: 30, carbs: 40, fat: 30 });
  });

  it('a percent edit updates the grams and keeps the percentages as typed', () => {
    const t = setPercentField(emptyDocument().targets, 'kcal', 1800);
    expect(t.percent.kcal).toBe(1800);
    expect(t.percent.carbs).toBe(40);
    expect(activeTargets({ ...t, mode: 'percent' }).kcal).toBe(1800);
  });

  it('a gram edit gives the calorie goal from the grams', () => {
    const t = setGramsField(emptyDocument().targets, 'carbs', 200);
    expect(t.grams).toEqual({ protein: 150, carbs: 200, fat: 67 });
    expect(t.percent.kcal).toBe(2003); // 150 P, 200 C, 67 F
  });

  it('the percentages must add up to 100 within half a point', () => {
    const t = emptyDocument().targets;
    expect(percentTotalsOk(t)).toBe(true);
    expect(percentTotalsOk(setPercentField(t, 'fat', 31))).toBe(false);
  });
});

describe('food lines', () => {
  it('filling a row uses the food’s default serving and clears overrides', () => {
    const egg = food('egg', 143, 12.6, 0.7, 9.5, 'g', 50);
    const row = fillLine({ ...emptyLineFor(), overrides: { kcal: 9 } }, egg);
    expect(row.foodId).toBe('egg');
    expect(row.amount).toBe(50);
    expect(row.overrides).toBeUndefined();
  });

  it('an override is set and cleared for that line only', () => {
    const row = setLineOverride(emptyLineFor(), 'fiber', 4);
    expect(row.overrides).toEqual({ fiber: 4 });
    expect(setLineOverride(row, 'fiber', null).overrides).toBeUndefined();
  });

  it('moves a row up, down, and into another meal', () => {
    const doc = emptyDocument();
    const breakfast = doc.mainMenu[0];
    const first = { ...emptyLineFor(), id: 'a' };
    const second = { ...emptyLineFor(), id: 'b' };
    let meals = [{ ...breakfast, foods: [first, second] }, doc.mainMenu[1], doc.mainMenu[2], doc.mainMenu[3]];
    meals = moveLine(meals, 'b', -1);
    expect(meals[0].foods.map((l) => l.id)).toEqual(['b', 'a']);
    meals = moveLineToMeal(meals, 'a', doc.mainMenu[1].id);
    expect(meals[1].foods.map((l) => l.id)).toEqual(['a']);
    expect(meals[0].foods.map((l) => l.id)).toEqual(['b']);
  });

  it('adds a meal named by its position, and deletes a meal', () => {
    const doc = emptyDocument();
    const added = addMeal(doc.mainMenu);
    expect(added.meals).toHaveLength(5);
    expect(added.meals[4].name).toBe('Meal 5');
    expect(deleteMeal(added.meals, added.id)).toHaveLength(4);
    expect(moveMeal(doc.mainMenu, doc.mainMenu[0].id, 1)[1].name).toBe('Breakfast');
  });

  it('copies a meal with its foods right after it, with new ids, and leaves the original alone', () => {
    const doc = emptyDocument();
    const line = { ...emptyLineFor(), id: 'a', foodId: 'f1', name: 'Rice', amount: 150 };
    const meals = [{ ...doc.mainMenu[0], foods: [line] }, ...doc.mainMenu.slice(1)];
    const copied = copyMeal(meals, meals[0].id);
    expect(copied.meals.map((m) => m.name)).toEqual(['Breakfast', 'Breakfast (copy)', 'Lunch', 'Dinner', 'Snack']);
    const copy = copied.meals[1];
    expect(copy.id).toBe(copied.id);
    expect(copy.id).not.toBe(meals[0].id);
    expect(copy.foods).toHaveLength(1);
    expect(copy.foods[0]).toMatchObject({ foodId: 'f1', name: 'Rice', amount: 150 });
    expect(copy.foods[0].id).not.toBe('a');
    copy.foods[0].amount = 999;
    expect(meals[0].foods[0].amount).toBe(150);
  });

  it('a copy keeps the name under 80 characters, drops the alternate-menu link, and a full plan copies nothing', () => {
    const doc = emptyDocument();
    const long = { ...doc.mainMenu[0], name: 'x'.repeat(80), mainMealId: 'main-1' };
    const copy = copyMeal([long], long.id).meals[1];
    expect(copy.name).toHaveLength(80);
    expect(copy.name.endsWith(' (copy)')).toBe(true);
    expect(copy.mainMealId).toBeUndefined();

    let full = doc.mainMenu;
    while (full.length < 12) full = addMeal(full).meals;
    expect(copyMeal(full, full[0].id)).toEqual({ meals: full, id: null });
    expect(copyMeal(doc.mainMenu, 'missing')).toEqual({ meals: doc.mainMenu, id: null });
  });

  it('adds a food from the database to the end of a meal, at its default serving', () => {
    const doc = emptyDocument();
    const egg = food('egg', 143, 12.6, 0.7, 9.5, 'g', 50);
    const meals = appendFood(doc.mainMenu, doc.mainMenu[0].id, egg);
    expect(meals[0].foods).toHaveLength(1);
    expect(meals[0].foods[0]).toMatchObject({ foodId: 'egg', name: 'Food egg', amount: 50, unit: 'g' });
  });

  it('a meal holds at most 40 foods', () => {
    const egg = food('egg', 143, 12.6, 0.7, 9.5);
    let meals = emptyDocument().mainMenu;
    for (let i = 0; i < 45; i++) meals = appendFood(meals, meals[0].id, egg);
    expect(meals[0].foods).toHaveLength(40);
  });
});

describe('unit choices for a food', () => {
  it('lists the serving unit, the equivalents, and grams when the food has a gram weight', () => {
    const shake: Food = {
      ...food('shake', 120, 24, 3, 1, 'scoop', 1),
      serving: { amount: 1, unit: 'scoop', grams: 30 },
      equivalents: [{ qty: 1, unit: 'scoop', grams: 30 }],
    };
    expect(unitOptions(shake)).toEqual(['scoop', 'g']);
    expect(unitOptions(food('rice', 130, 2.7, 28.2, 0.3))).toEqual(['g']);
  });
});

describe('totals, progress and distribution', () => {
  it('adds up the foods in a menu', () => {
    const chicken = food('chicken', 165, 31, 0, 3.6);
    const meals = [{ id: 'm', name: 'Lunch', foods: [{ ...emptyLineFor(), id: 'l1', foodId: 'chicken', amount: 150, unit: 'g' }] }];
    const totals = menuTotals(meals, foodsById([chicken]));
    expect(totals.kcal).toBeCloseTo(247.5, 5);
    expect(totals.protein).toBeCloseTo(46.5, 5);
  });

  it('left, total and percent agree with the summed food calories', () => {
    expect(formatProgress('total', 0, 2000, '')).toBe('0 / 2000');
    expect(formatProgress('left', 184, 1999, '')).toBe('1815 left');
    expect(formatProgress('percent', 184, 2000, '')).toBe('9%');
  });

  it('a bar stops at 100 percent', () => {
    expect(barPercent(2400, 2000)).toBe(100);
    expect(barPercent(10, 0)).toBe(0);
  });

  it('a single food in one meal is 100 percent of that meal', () => {
    const egg = food('egg', 184, 10, 1, 12);
    const meals = [{ id: 'm', name: 'Breakfast', foods: [{ ...emptyLineFor(), id: 'l', foodId: 'egg', amount: 100, unit: 'g' }] }];
    const d = distribution(meals, foodsById([egg]), 2000);
    expect(d.programmed).toBeCloseTo(184, 5);
    expect(d.meals[0].pct).toBe(100);
  });
});

describe('Auto Balance', () => {
  const protein = food('protein', 100, 20, 0, 1);
  const carb = food('carb', 100, 2, 25, 0);
  const meals = () => [
    {
      id: 'm',
      name: 'Lunch',
      foods: [
        { ...emptyLineFor(), id: 'edited', foodId: 'protein', amount: 100, unit: 'g' },
        { ...emptyLineFor(), id: 'other', foodId: 'carb', amount: 100, unit: 'g' },
      ],
    },
  ];
  const byId = foodsById([protein, carb]);

  it('with it off, only the edited line changes', () => {
    const out = applyAmountEdit(meals(), 'edited', 200, byId, { kcal: 2000, protein: 150, carbs: 200, fat: 67 }, false);
    expect(out.changed).toEqual([]);
    expect(out.meals[0].foods[0].amount).toBe(200);
    expect(out.meals[0].foods[1].amount).toBe(100);
  });

  it('with it on, the other lines move, the edited line keeps its amount, and moved lines lose their overrides', () => {
    const out = applyAmountEdit(meals(), 'edited', 200, byId, { kcal: 2000, protein: 150, carbs: 200, fat: 67 }, true);
    expect(out.meals[0].foods[0].amount).toBe(200);
    expect(out.changed).toEqual(['other']);
    expect(out.meals[0].foods[1].amount).not.toBe(100);
    expect(out.meals[0].foods[1].amount % 5).toBe(0);
  });
});

describe('alternate menus', () => {
  it('a new alternate menu is a copy of main, and removing it leaves main alone', () => {
    const doc = emptyDocument();
    const added = addAlternateMenu(doc);
    expect(added.doc.alternateMenus).toHaveLength(1);
    expect(added.doc.alternateMenus[0].name).toBe('Menu 1');
    expect(added.doc.alternateMenus[0].meals.map((m) => m.mainMealId)).toEqual(doc.mainMenu.map((m) => m.id));
    expect(removeAlternateMenu(added.doc, added.id).mainMenu).toEqual(doc.mainMenu);
  });

  it('renames the first menu and an alternate one, e.g. training days and rest days', () => {
    const added = addAlternateMenu(emptyDocument());
    const named = renameMenu(renameMenu(added.doc, 'main', 'Training days'), added.id, 'Rest days');
    expect(menuName(named, 'main')).toBe('Training days');
    expect(menuName(named, added.id)).toBe('Rest days');
    expect(named.alternateMenus[0].meals).toEqual(added.doc.alternateMenus[0].meals);
    expect(saveProblems('Plan', 'food', named)).toEqual([]);
  });

  it('starts the first menu as "Main menu" and cuts a long name to 80 characters', () => {
    const doc = emptyDocument();
    expect(doc.mainMenuName).toBe('Main menu');
    expect(menuName(renameMenu(doc, 'main', 'x'.repeat(100)), 'main')).toHaveLength(80);
  });

  it('labels a menu by its default name while the coach clears it, and blocks saving until it has one', () => {
    const added = addAlternateMenu(emptyDocument());
    const cleared = renameMenu(renameMenu(added.doc, 'main', '  '), added.id, '');
    expect(menuLabel(cleared, 'main')).toBe('Main menu');
    expect(menuLabel(cleared, added.id)).toBe('Menu 1');
    expect(saveProblems('Plan', 'food', cleared).map((p) => p.key)).toContain('menu-name');
  });

  it('names the menu in a save problem', () => {
    const doc = renameMenu(emptyDocument(), 'main', 'Rest days');
    const unnamedMeal: MealPlanDocument = { ...doc, mainMenu: [{ ...doc.mainMenu[0], name: '' }, ...doc.mainMenu.slice(1)] };
    expect(saveProblems('Plan', 'food', unnamedMeal).map((p) => p.message)).toContain('Rest days has a meal with no name.');
  });
});

describe('macro-only meal targets', () => {
  it('three meals share the day at 33.34 / 33.33 / 33.33 and the day matches', () => {
    const doc = addTargetMeals({ ...emptyDocument(), targetMeals: null });
    expect(doc.targetMeals!.map((m) => m.target.sharePct)).toEqual([33.34, 33.33, 33.33]);
    const result = allocation(doc)!;
    expect(result.matches).toBe(true);
  });
});

describe('saving', () => {
  it('blocks a save with no name, a percent total that is not 100, a zero amount, or a flexible range turned around', () => {
    const doc = emptyDocument();
    expect(saveProblems('', 'food', doc).map((p) => p.key)).toContain('name');
    const off = { ...doc, targets: setPercentField(doc.targets, 'fat', 31) };
    expect(saveProblems('Plan', 'macro', off).map((p) => p.key)).toContain('percent');
    // A food-based plan has no daily targets to fix: its totals come from its foods.
    expect(saveProblems('Plan', 'food', off).map((p) => p.key)).not.toContain('percent');
    const withAmountless: MealPlanDocument = {
      ...doc,
      mainMenu: [{ ...doc.mainMenu[0], foods: [{ ...emptyLineFor(), foodId: 'egg', amount: 0, name: 'Egg' }] }, ...doc.mainMenu.slice(1)],
    };
    expect(saveProblems('Plan', 'food', withAmountless).some((p) => p.key.startsWith('line-'))).toBe(true);
    expect(saveProblems('Plan', 'food', doc)).toEqual([]);
  });

  it('drops the empty rows on save', () => {
    const doc = emptyDocument();
    expect(prepareForSave(doc).mainMenu.every((m) => m.foods.length === 0)).toBe(true);
  });
});

describe('parsing a saved document', () => {
  it('accepts a document the builder made', () => {
    const doc = JSON.parse(JSON.stringify(emptyDocument())) as unknown;
    expect(parseDocument(doc).ok).toBe(true);
  });

  it('keeps a renamed first menu, and reads a template saved before menus had names as "Main menu"', () => {
    const renamed = parseDocument(JSON.parse(JSON.stringify({ ...emptyDocument(), mainMenuName: 'Training days' })));
    expect(renamed.ok && renamed.value.mainMenuName).toBe('Training days');
    const older: Record<string, unknown> = JSON.parse(JSON.stringify(emptyDocument()));
    delete older.mainMenuName;
    const parsed = parseDocument(older);
    expect(parsed.ok && parsed.value.mainMenuName).toBe('Main menu');
    expect(parseDocument({ ...emptyDocument(), mainMenuName: 'x'.repeat(81) }).ok).toBe(false);
  });

  it('refuses an unknown nutrient, too many meals, a text amount, and a percent below zero', () => {
    const base = emptyDocument();
    expect(parseDocument({ ...base, microTargets: { bogus: 1 } }).ok).toBe(false);
    expect(parseDocument({ ...base, mainMenu: Array.from({ length: 13 }, (_, i) => ({ id: `m${i}`, name: 'x', foods: [] })) }).ok).toBe(false);
    const textAmount = { ...base, mainMenu: [{ id: 'm', name: 'Lunch', foods: [{ id: 'l', foodId: 'f', amount: '100', unit: 'g', clientSwaps: [] }] }] };
    expect(parseDocument(textAmount).ok).toBe(false);
    expect(parseDocument({ ...base, targets: { ...base.targets, percent: { ...base.targets.percent, carbs: -1 } } }).ok).toBe(false);
  });

  it('lists every food the document uses, including client swaps', () => {
    const doc = emptyDocument();
    const withFoods: MealPlanDocument = {
      ...doc,
      mainMenu: [
        { ...doc.mainMenu[0], foods: [{ ...emptyLineFor(), foodId: 'egg', amount: 50, unit: 'g', clientSwaps: [{ foodId: 'tofu', amount: 100, unit: 'g' }] }] },
      ],
    };
    expect(foodIdsIn(withFoods).sort()).toEqual(['egg', 'tofu']);
  });
});

function emptyLineFor(): FoodLine {
  return { id: 'x', foodId: null, name: '', amount: 0, unit: 'g', clientSwaps: [] };
}

describe('the name of a copied meal plan', () => {
  it('adds (copy) to the name', () => {
    expect(copyName('Maria Lopez - Diet')).toBe('Maria Lopez - Diet (copy)');
  });

  it('keeps a long name inside the limit, with (copy) whole', () => {
    const copied = copyName('x'.repeat(MAX_PLAN_NAME));
    expect(copied).toHaveLength(MAX_PLAN_NAME);
    expect(copied.endsWith('x (copy)')).toBe(true);
  });

  it('leaves no double space where a long name is cut', () => {
    const cutAt = MAX_PLAN_NAME - ' (copy)'.length;
    expect(copyName(`${'x'.repeat(cutAt - 1)} and more words`)).toBe(`${'x'.repeat(cutAt - 1)} (copy)`);
  });
});
