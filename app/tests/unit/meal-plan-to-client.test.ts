import { describe, expect, it } from 'vitest';
import { emptyDocument } from '@/lib/meal-plan/doc';
import { foodIdsOf, templateToClientPlan } from '@/lib/meal-plan/to-client-plan';
import type { AlternateMenu, DailyTargets, Food, FoodLine, Meal, MealPlanTemplate } from '@/lib/meal-plan/types';

const food = (over: Partial<Food> & { id: string; name: string }): Food => ({
  category: 'Poultry Products',
  equivalents: [],
  serving: { amount: 100, unit: 'g', grams: 100 },
  nutrition: { kcal: 165, protein: 31, carbs: 0, fat: 3.6, micros: {} },
  ...over,
});

const line = (id: string, foodId: string | null, amount: number, unit: string): FoodLine => ({
  id,
  foodId,
  name: 'row',
  amount,
  unit,
  clientSwaps: [],
});

const meal = (id: string, name: string, foods: FoodLine[]): Meal => ({ id, name, foods });

const percentTargets: DailyTargets = {
  mode: 'percent',
  percent: { kcal: 2000, protein: 30, carbs: 40, fat: 30 },
  grams: { protein: 150, carbs: 199, fat: 67 },
};

function template(mainMenu: Meal[], planType: 'food' | 'macro' = 'food', targets: DailyTargets = percentTargets): MealPlanTemplate {
  return {
    id: 'tpl-1',
    name: 'Ana',
    planType,
    updatedAt: '2026-12-09T00:00:00Z',
    document: { ...emptyDocument(), targets, mainMenu },
  };
}

const chicken = food({ id: '11111111-1111-4111-8111-111111111111', name: 'Chicken breast' });
const egg = food({
  id: '22222222-2222-4222-8222-222222222222',
  name: 'Egg',
  serving: { amount: 1, unit: 'egg', grams: 50 },
});
const whey = food({
  id: '33333333-3333-4333-8333-333333333333',
  name: 'Whey',
  serving: { amount: 1, unit: 'scoop', grams: 30 },
});
const foods = new Map([chicken, egg, whey].map((f) => [f.id, f]));

describe('templateToClientPlan', () => {
  it('takes the targets from what the foods add up to, and converts each line to grams', () => {
    const result = templateToClientPlan(
      template([
        meal('m1', 'Breakfast', [
          line('a', chicken.id, 150, 'g'),
          line('b', egg.id, 2, 'egg'),
          line('c', whey.id, 2, 'scoop'),
        ]),
      ]),
      foods,
    );
    expect(result).toEqual({
      ok: true,
      plan: {
        // 150 g chicken (1.5 servings) + 2 eggs + 2 scoops, each serving 165 kcal · 31 P · 0 C · 3.6 F.
        kcal: 908,
        protein: 170.5,
        carbs: 0,
        fat: 19.8,
        meals: [
          {
            name: 'Breakfast',
            items: [
              { food_id: chicken.id, grams: 150 },
              { food_id: egg.id, grams: 100 },
              { food_id: whey.id, grams: 60 },
            ],
          },
        ],
        menuName: 'Main menu',
        alternateMenus: [],
      },
    });
  });

  it('ignores daily targets saved in the template and uses the foods', () => {
    const result = templateToClientPlan(
      template([meal('m1', 'Lunch', [line('a', chicken.id, 400, 'g')])], 'food', {
        mode: 'grams',
        percent: { kcal: 2000, protein: 30, carbs: 40, fat: 30 },
        grams: { protein: 120, carbs: 200, fat: 60 },
      }),
      foods,
    );
    expect(result.ok && result.plan).toMatchObject({ kcal: 660, protein: 124, carbs: 0, fat: 14.4 });
  });

  it('skips empty rows and rows with no amount', () => {
    const result = templateToClientPlan(
      template([meal('m1', 'Dinner', [line('a', null, 0, 'g'), line('b', chicken.id, 0, 'g'), line('c', chicken.id, 400, 'g')])]),
      foods,
    );
    expect(result.ok && result.plan.meals[0].items).toEqual([{ food_id: chicken.id, grams: 400 }]);
  });

  it('refuses a macro-only template', () => {
    const result = templateToClientPlan(template([meal('m1', 'Breakfast', [])], 'macro'), foods);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.error).toMatch(/daily targets only/);
  });

  it("copies a coach's own food, which the client can read once it is in their plan", () => {
    const own = food({ id: '44444444-4444-4444-8444-444444444444', name: 'Mum’s stew', ownerId: 'acct-1' });
    const result = templateToClientPlan(template([meal('m1', 'Dinner', [line('a', own.id, 400, 'g')])]), new Map([[own.id, own]]));
    expect(result.ok && result.plan.meals[0].items).toEqual([{ food_id: own.id, grams: 400 }]);
  });

  it('refuses a unit that cannot be turned into grams and names the food', () => {
    const bread = food({ id: '55555555-5555-4555-8555-555555555555', name: 'Sourdough bread' });
    const result = templateToClientPlan(template([meal('m1', 'Breakfast', [line('a', bread.id, 2, 'slice')])]), new Map([[bread.id, bread]]));
    expect(!result.ok && result.error).toMatch(/Sourdough bread.*slice/);
  });

  it('copies a food with no gram weight as Qty instead of refusing it', () => {
    const wholeEgg = food({ id: '66666666-6666-4666-8666-666666666666', name: 'whole egg', serving: { amount: 1, unit: 'serving' } });
    const result = templateToClientPlan(
      template([meal('m1', 'Breakfast', [line('a', wholeEgg.id, 1, 'serving'), line('b', chicken.id, 300, 'g')])]),
      new Map([wholeEgg, chicken].map((f) => [f.id, f])),
    );
    expect(result.ok && result.plan.meals[0].items).toEqual([
      { food_id: wholeEgg.id, quantity: 1 },
      { food_id: chicken.id, grams: 300 },
    ]);
    // The counted egg still counts toward the totals: 1 serving (165 kcal) + 300 g chicken (495 kcal).
    expect(result.ok && result.plan.kcal).toBe(660);
  });

  it('refuses a Qty line above the limit', () => {
    const wholeEgg = food({ id: '66666666-6666-4666-8666-666666666666', name: 'whole egg', serving: { amount: 1, unit: 'serving' } });
    const result = templateToClientPlan(template([meal('m1', 'Breakfast', [line('a', wholeEgg.id, 1001, 'serving')])]), new Map([[wholeEgg.id, wholeEgg]]));
    expect(!result.ok && result.error).toMatch(/whole egg is more than 1000 Qty/);
  });

  it('refuses a food that is no longer available', () => {
    const result = templateToClientPlan(template([meal('m1', 'Breakfast', [line('a', chicken.id, 100, 'g')])]), new Map());
    expect(!result.ok && result.error).toMatch(/no longer available/);
  });

  it('refuses more meals than a client plan holds', () => {
    const many = Array.from({ length: 9 }, (_, i) => meal(`m${i}`, `Meal ${i + 1}`, [line(`l${i}`, chicken.id, 100, 'g')]));
    const result = templateToClientPlan(template(many), foods);
    expect(!result.ok && result.error).toMatch(/up to 8 meals. This template has 9/);
  });

  it('refuses foods that add up to less than 500 kcal, and says how much they add up to', () => {
    const result = templateToClientPlan(template([meal('m1', 'Snack', [line('a', chicken.id, 100, 'g')])]), foods);
    expect(!result.ok && result.error).toMatch(/add up to 165 kcal. A client's plan needs 500 to 10000 kcal/);
  });

  it('refuses a template with no meals', () => {
    const result = templateToClientPlan(template([]), foods);
    expect(!result.ok && result.error).toMatch(/no meals/);
  });

  it('leaves out meals that have no foods, and refuses when no meal has any', () => {
    const mixed = templateToClientPlan(
      template([meal('m1', 'Breakfast', [line('a', chicken.id, 400, 'g')]), meal('m2', 'Lunch', []), meal('m3', 'Dinner', [])]),
      foods,
    );
    expect(mixed.ok && mixed.plan.meals.map((m) => m.name)).toEqual(['Breakfast']);

    const empty = templateToClientPlan(template([meal('m1', 'Breakfast', []), meal('m2', 'Lunch', [])]), foods);
    expect(!empty.ok && empty.error).toMatch(/no foods to copy/);
  });
});

describe('foodIdsOf', () => {
  it('lists each food on the main menu once', () => {
    const ids = foodIdsOf(
      template([meal('m1', 'A', [line('a', chicken.id, 100, 'g'), line('b', null, 0, 'g')]), meal('m2', 'B', [line('c', chicken.id, 50, 'g')])]),
    );
    expect(ids).toEqual([chicken.id]);
  });
});

// A template with alternate menus, as on the Sam Lee case: the main menu "Training days", then "Rest days" and "Refeed".
function menusTemplate(alternateMenus: AlternateMenu[]): MealPlanTemplate {
  return {
    id: 'tpl-2',
    name: 'Sam Lee',
    planType: 'food',
    updatedAt: '2026-12-14T00:00:00Z',
    document: {
      ...emptyDocument(),
      targets: percentTargets,
      mainMenuName: 'Training days',
      mainMenu: [meal('m1', 'Breakfast', [line('a', chicken.id, 400, 'g')])],
      alternateMenus,
    },
  };
}

const restAndRefeed: AlternateMenu[] = [
  {
    id: 'alt-1',
    name: 'Rest days',
    meals: [meal('r1', 'Meal 1', [line('a', egg.id, 2, 'egg')]), meal('r2', 'Meal 2', [line('b', chicken.id, 300, 'g')])],
  },
  { id: 'alt-2', name: 'Refeed', meals: [meal('f1', 'Dinner', [line('c', chicken.id, 600, 'g')])] },
];

describe('templateToClientPlan with alternate menus', () => {
  it('copies every menu in the template order, each with its own meals and targets', () => {
    const result = templateToClientPlan(menusTemplate(restAndRefeed), foods);
    expect(result).toEqual({
      ok: true,
      plan: {
        kcal: 660,
        protein: 124,
        carbs: 0,
        fat: 14.4,
        meals: [{ name: 'Breakfast', items: [{ food_id: chicken.id, grams: 400 }] }],
        menuName: 'Training days',
        alternateMenus: [
          {
            name: 'Rest days',
            kcal: 825,
            protein: 155,
            carbs: 0,
            fat: 18,
            meals: [
              { name: 'Meal 1', items: [{ food_id: egg.id, grams: 100 }] },
              { name: 'Meal 2', items: [{ food_id: chicken.id, grams: 300 }] },
            ],
          },
          {
            name: 'Refeed',
            kcal: 990,
            protein: 186,
            carbs: 0,
            fat: 21.6,
            meals: [{ name: 'Dinner', items: [{ food_id: chicken.id, grams: 600 }] }],
          },
        ],
      },
    });
  });

  it('refuses a menu with no foods, and names it instead of leaving it out', () => {
    const empty: AlternateMenu[] = [{ id: 'alt-1', name: 'Rest days', meals: [meal('r1', 'Meal 1', [])] }];
    const result = templateToClientPlan(menusTemplate(empty), foods);
    expect(!result.ok && result.error).toBe('"Rest days" has no foods to copy. Add foods to a meal first.');
  });

  it('refuses a menu that adds up to less than 500 kcal, and names it', () => {
    const small: AlternateMenu[] = [{ id: 'alt-1', name: 'Rest days', meals: [meal('r1', 'Meal 1', [line('a', chicken.id, 100, 'g')])] }];
    const result = templateToClientPlan(menusTemplate(small), foods);
    expect(!result.ok && result.error).toMatch(/The foods of "Rest days" add up to 165 kcal. Each menu needs 500 to 10000 kcal/);
  });

  it('refuses more menus than a client plan holds', () => {
    const many: AlternateMenu[] = Array.from({ length: 8 }, (_, i) => ({
      id: `alt-${i}`,
      name: `Menu ${i + 2}`,
      meals: [meal(`x${i}`, 'Meal', [line(`l${i}`, chicken.id, 400, 'g')])],
    }));
    const result = templateToClientPlan(menusTemplate(many), foods);
    expect(!result.ok && result.error).toMatch(/holds up to 8 menus. This template has 9/);
  });

  it('keeps the copy as it was when the template changes later', () => {
    const template = menusTemplate(JSON.parse(JSON.stringify(restAndRefeed)) as AlternateMenu[]);
    const result = templateToClientPlan(template, foods);
    template.document.alternateMenus[0].meals[1].foods[0].amount = 999;
    expect(result.ok && result.plan.alternateMenus[0].meals[1]).toEqual({ name: 'Meal 2', items: [{ food_id: chicken.id, grams: 300 }] });
  });

  it('lists the foods of every menu, each once', () => {
    expect(foodIdsOf(menusTemplate(restAndRefeed)).sort()).toEqual([chicken.id, egg.id].sort());
  });
});
