import type { NutrientKey } from './nutrients';

// Section 15 of the build script. Rich text is plain text for now; the notes fields hold a string.
export type RichText = string;
export type Macro = 'protein' | 'carbs' | 'fat';
export type Macros = Record<Macro, number>;

export interface Nutrition extends Macros {
  kcal: number;
  micros: Partial<Record<NutrientKey, number>>; // a missing key means the food has no data for it
}

export interface Food {
  id: string;
  name: string;
  brand?: string;
  foodType?: string;
  flavor?: string;
  category: string; // 'My Foods' is the coach's own; otherwise a database category
  ownerId?: string; // set for a coach's own food
  photoUrl?: string;
  serving: { amount: number; unit: string; grams?: number }; // e.g. {100,'g',100} or {1,'scoop',30}
  equivalents: { qty: number; unit: string; note?: string; grams?: number }[];
  nutrition: Nutrition; // per `serving`
  link?: string;
  notes?: RichText;
}

export interface FoodLine {
  id: string;
  foodId: string | null; // null = an empty row
  name: string; // a snapshot for display
  photoUrl?: string;
  amount: number;
  unit: string;
  overrides?: Partial<Record<'kcal' | Macro | NutrientKey, number>>;
  clientSwaps: { foodId: string; amount: number; unit: string }[]; // at most 5
}

export interface MealTarget {
  mode: 'percent' | 'grams';
  sharePct: number;
  autoFill: boolean; // "Automatically fill remaining calories"
  flexible?: { minPct: number; maxPct: number };
  splitPct: Macros; // % of the meal's kcal
  balanceMacros: boolean; // "Balance macros from the remaining daily targets"
  grams?: Macros; // when mode = 'grams'
}

export interface Meal {
  id: string;
  name: string;
  time?: string;
  foods: FoodLine[];
  notes?: RichText;
  mainMealId?: string; // alternate menus only
}

export interface TargetMeal {
  id: string;
  name: string;
  time?: string;
  target: MealTarget;
  notes?: RichText;
}

export interface DailyTargets {
  mode: 'percent' | 'grams';
  percent: { kcal: number } & Macros; // percentages of the calorie goal
  grams: Macros;
}

export interface AlternateMenu {
  id: string;
  name: string;
  meals: Meal[];
}

// The part of a template that is stored as one document. The name and the plan type are columns on the row.
export interface MealPlanDocument {
  description: RichText;
  instructions: RichText;
  targets: DailyTargets;
  microTargets: Partial<Record<NutrientKey, number>>;
  visibleNutrientColumns: NutrientKey[];
  autoBalance: boolean;
  mainMenuName: string; // the coach can rename it, e.g. "Training days"; templates saved before this read as "Main menu"
  mainMenu: Meal[];
  alternateMenus: AlternateMenu[];
  targetMeals: TargetMeal[] | null; // null = "Daily targets only"
}

export interface MealPlanTemplate {
  id: string;
  name: string;
  planType: 'food' | 'macro';
  document: MealPlanDocument;
  updatedAt: string;
}
