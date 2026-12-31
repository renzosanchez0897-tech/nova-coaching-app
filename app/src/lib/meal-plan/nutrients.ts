// The 66 nutrients the meal plan builder tracks, in six groups. The keys are what the foods store (foods.micros) and what the
// targets use. Units are the units the coach sees; a food's amount for a nutrient is in that unit.

export const NUTRIENT_GROUPS = {
  Carbohydrate: ['fiber', 'solubleFiber', 'insolubleFiber', 'sugar', 'addedSugar', 'netCarbs', 'starch', 'fructose', 'allulose'],
  Fats: ['saturated', 'mono', 'poly', 'trans', 'omega3', 'ala', 'epa', 'dha', 'omega6', 'la', 'aa', 'cholesterol', 'phytosterols'],
  Vitamins: ['vitA', 'vitC', 'vitD', 'vitE', 'vitK', 'b1', 'b2', 'b3', 'b5', 'b6', 'b12', 'folate', 'biotin', 'choline', 'retinol'],
  Minerals: ['sodium', 'potassium', 'calcium', 'iron', 'magnesium', 'phosphorus', 'zinc', 'copper', 'manganese', 'selenium', 'iodine', 'fluoride'],
  'Amino acids': ['histidine', 'isoleucine', 'leucine', 'lysine', 'methionine', 'phenylalanine', 'threonine', 'tryptophan', 'valine', 'cystine', 'tyrosine', 'hydroxyproline'],
  Other: ['water', 'caffeine', 'alcohol', 'oxalate', 'phytate'],
} as const;

export type NutrientGroup = keyof typeof NUTRIENT_GROUPS;
export type NutrientKey = (typeof NUTRIENT_GROUPS)[NutrientGroup][number];

export const ALL_NUTRIENT_KEYS = Object.values(NUTRIENT_GROUPS).flat() as NutrientKey[];

type Meta = { label: string; unit: string; defaultTarget?: number };

// Labels, units and the default daily targets (section 6 of the build script). A nutrient with no default starts blank.
export const NUTRIENTS: Record<NutrientKey, Meta> = {
  fiber: { label: 'Fiber', unit: 'g', defaultTarget: 28 },
  solubleFiber: { label: 'Sol. fiber', unit: 'g' },
  insolubleFiber: { label: 'Insol. fiber', unit: 'g' },
  sugar: { label: 'Sugar', unit: 'g' },
  addedSugar: { label: 'Added sugar', unit: 'g', defaultTarget: 50 },
  netCarbs: { label: 'Net carbs', unit: 'g' },
  starch: { label: 'Starch', unit: 'g' },
  fructose: { label: 'Fructose', unit: 'g' },
  allulose: { label: 'Allulose', unit: 'g' },

  saturated: { label: 'Saturated', unit: 'g', defaultTarget: 20 },
  mono: { label: 'Mono', unit: 'g' },
  poly: { label: 'Poly', unit: 'g' },
  trans: { label: 'Trans', unit: 'g' },
  omega3: { label: 'Omega-3', unit: 'g', defaultTarget: 1.6 },
  ala: { label: 'ALA', unit: 'g' },
  epa: { label: 'EPA', unit: 'g' },
  dha: { label: 'DHA', unit: 'g' },
  omega6: { label: 'Omega-6', unit: 'g', defaultTarget: 17 },
  la: { label: 'LA', unit: 'g' },
  aa: { label: 'AA', unit: 'g' },
  cholesterol: { label: 'Cholesterol', unit: 'mg', defaultTarget: 300 },
  phytosterols: { label: 'Phytosterols', unit: 'mg' },

  vitA: { label: 'Vit A', unit: 'µg', defaultTarget: 900 },
  vitC: { label: 'Vit C', unit: 'mg', defaultTarget: 90 },
  vitD: { label: 'Vit D', unit: 'IU', defaultTarget: 800 },
  vitE: { label: 'Vit E', unit: 'mg', defaultTarget: 15 },
  vitK: { label: 'Vit K', unit: 'µg', defaultTarget: 120 },
  b1: { label: 'B1', unit: 'mg', defaultTarget: 1.2 },
  b2: { label: 'B2', unit: 'mg', defaultTarget: 1.3 },
  b3: { label: 'B3', unit: 'mg', defaultTarget: 16 },
  b5: { label: 'B5', unit: 'mg', defaultTarget: 5 },
  b6: { label: 'B6', unit: 'mg', defaultTarget: 1.7 },
  b12: { label: 'B12', unit: 'µg', defaultTarget: 2.4 },
  folate: { label: 'Folate', unit: 'µg', defaultTarget: 400 },
  biotin: { label: 'Biotin', unit: 'µg', defaultTarget: 30 },
  choline: { label: 'Choline', unit: 'mg', defaultTarget: 550 },
  retinol: { label: 'Retinol', unit: 'µg' },

  sodium: { label: 'Sodium', unit: 'mg', defaultTarget: 2300 },
  potassium: { label: 'Potassium', unit: 'mg', defaultTarget: 4700 },
  calcium: { label: 'Calcium', unit: 'mg', defaultTarget: 1300 },
  iron: { label: 'Iron', unit: 'mg', defaultTarget: 18 },
  magnesium: { label: 'Magnesium', unit: 'mg', defaultTarget: 420 },
  phosphorus: { label: 'Phosphorus', unit: 'mg', defaultTarget: 1250 },
  zinc: { label: 'Zinc', unit: 'mg', defaultTarget: 11 },
  copper: { label: 'Copper', unit: 'mg', defaultTarget: 0.9 },
  manganese: { label: 'Manganese', unit: 'mg', defaultTarget: 2.3 },
  selenium: { label: 'Selenium', unit: 'µg', defaultTarget: 55 },
  iodine: { label: 'Iodine', unit: 'µg', defaultTarget: 150 },
  fluoride: { label: 'Fluoride', unit: 'µg', defaultTarget: 4000 },

  histidine: { label: 'Histidine', unit: 'g', defaultTarget: 0.7 },
  isoleucine: { label: 'Isoleucine', unit: 'g', defaultTarget: 1.4 },
  leucine: { label: 'Leucine', unit: 'g', defaultTarget: 2.73 },
  lysine: { label: 'Lysine', unit: 'g', defaultTarget: 2.1 },
  methionine: { label: 'Methionine', unit: 'g', defaultTarget: 1.05 },
  phenylalanine: { label: 'Phenylalanine', unit: 'g', defaultTarget: 1.75 },
  threonine: { label: 'Threonine', unit: 'g', defaultTarget: 1.05 },
  tryptophan: { label: 'Tryptophan', unit: 'g', defaultTarget: 0.28 },
  valine: { label: 'Valine', unit: 'g', defaultTarget: 1.82 },
  cystine: { label: 'Cystine', unit: 'g' },
  tyrosine: { label: 'Tyrosine', unit: 'g' },
  hydroxyproline: { label: 'Hydroxyproline', unit: 'g' },

  water: { label: 'Water', unit: 'g' },
  caffeine: { label: 'Caffeine', unit: 'mg' },
  alcohol: { label: 'Alcohol', unit: 'g' },
  oxalate: { label: 'Oxalate', unit: 'mg' },
  phytate: { label: 'Phytate', unit: 'mg' },
};

export function isNutrientKey(value: string): value is NutrientKey {
  return (ALL_NUTRIENT_KEYS as string[]).includes(value);
}

export function defaultMicroTargets(): Partial<Record<NutrientKey, number>> {
  const out: Partial<Record<NutrientKey, number>> = {};
  for (const key of ALL_NUTRIENT_KEYS) {
    const target = NUTRIENTS[key].defaultTarget;
    if (target !== undefined) out[key] = target;
  }
  return out;
}
