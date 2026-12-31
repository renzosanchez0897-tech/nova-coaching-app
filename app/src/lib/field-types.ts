// The shared field-type engine for the Daily Log and the Weekly Check-in (spec 10, step 1). These are the rules only: the
// coach editors and the client inputs are built on top of them in later steps. A value is kept in typed columns
// (num1, num2, text, bool, choices, media), so charts can read numbers without parsing text.

export const FIELD_TYPES = [
  'number',
  'number_pair',
  'number_note',
  'text',
  'yes_no',
  'scale',
  'multiple_choice',
  'star_rating',
  'opinion',
  'photo',
  'video',
] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

// The unit list from the spec. The empty string means "No unit". A custom unit is free text, up to UNIT_MAX characters.
export const UNITS = [
  '',
  '%',
  'score',
  'count',
  'steps',
  'lbs',
  'kg',
  'oz',
  'g',
  'mg',
  'mcg',
  'in',
  'cm',
  'mm',
  'mL',
  'L',
  '°F',
  '°C',
  'bpm',
  'ms',
  'seconds',
  'minutes',
  'hours',
  'kcal',
  'mg/dL',
  'mmol/L',
  'mmHg',
] as const;
export const UNIT_MAX = 12;
export const OTHER_CHOICE = 'Other';
export const OPINION_LABELS = ['Terrible', 'Poor', 'Okay', 'Good', 'Great'];
export const TEXT_MAX = 2000;
export const NOTE_MAX = 500;

export type NumberConfig = { unit: string; min: number | null; max: number | null; total: number | null };
export type PairConfig = { unit: string; firstLabel: string; secondLabel: string };
export type NoteConfig = { unit: string; min: number | null; max: number | null; notePrompt: string };
export type TextConfig = { multiline: boolean };
export type YesNoConfig = Record<string, never>;
export type ScaleConfig = { min: number; max: number };
export type ChoiceConfig = { options: string[]; multiple: boolean; allowOther: boolean };
export type StarConfig = { stars: number };
export type OpinionConfig = { labels: string[] };
export type MediaConfig = {
  instructions: string;
  slots: string[];
  required: number;
  captions: 'off' | 'optional' | 'required';
  sources: ('camera' | 'library')[];
};

export type FieldConfigs = {
  number: NumberConfig;
  number_pair: PairConfig;
  number_note: NoteConfig;
  text: TextConfig;
  yes_no: YesNoConfig;
  scale: ScaleConfig;
  multiple_choice: ChoiceConfig;
  star_rating: StarConfig;
  opinion: OpinionConfig;
  photo: MediaConfig;
  video: MediaConfig;
};

const DEFAULT_CONFIG: FieldConfigs = {
  number: { unit: '', min: null, max: null, total: null },
  number_pair: { unit: 'mmHg', firstLabel: 'Systolic', secondLabel: 'Diastolic' },
  number_note: { unit: '', min: null, max: null, notePrompt: 'How did it feel?' },
  text: { multiline: false },
  yes_no: {},
  scale: { min: 1, max: 10 },
  multiple_choice: { options: [], multiple: false, allowOther: false },
  star_rating: { stars: 5 },
  opinion: { labels: OPINION_LABELS },
  photo: { instructions: '', slots: [], required: 0, captions: 'off', sources: ['camera', 'library'] },
  video: { instructions: '', slots: [], required: 0, captions: 'off', sources: ['camera', 'library'] },
};

// A fresh copy of a type's default settings, so a caller can change it without touching the defaults.
export function defaultConfig<T extends FieldType>(type: T): FieldConfigs[T] {
  return structuredClone(DEFAULT_CONFIG[type]);
}

export type FieldValue = {
  num1?: number | null;
  num2?: number | null;
  text?: string | null;
  bool?: boolean | null;
  choices?: string[];
  media?: MediaItem[];
};
export type MediaItem = { slot: string; url: string; caption?: string };
export type Checked = { ok: true; value: FieldValue } | { ok: false; error: string };

const pass = (value: FieldValue): Checked => ({ ok: true, value });
const fail = (error: string): Checked => ({ ok: false, error });

// A unit is one of the list, or a custom unit of 1 to UNIT_MAX characters. Returns the problem, or null when it is fine.
export function unitProblem(unit: string): string | null {
  if ((UNITS as readonly string[]).includes(unit)) return null;
  const trimmed = unit.trim();
  if (trimmed === '' || trimmed.length > UNIT_MAX) return `Use a custom unit of 1 to ${UNIT_MAX} characters.`;
  return null;
}

function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

// Up to one decimal place, without a trailing ".0".
function shortNumber(n: number): string {
  return String(Math.round(n * 10) / 10);
}

function withUnit(text: string, unit: string): string {
  if (unit === '') return text;
  return unit === '%' ? `${text}%` : `${text} ${unit}`;
}

function rangeText(min: number | null, max: number | null): string {
  if (min !== null && max !== null) return `from ${min} to ${max}`;
  if (min !== null) return `of ${min} or more`;
  if (max !== null) return `of ${max} or less`;
  return '';
}

type RangeConfig = { min: number | null; max: number | null; total?: number | null };

// A number. With a total, the answer is a count out of that total and is stored as a percentage.
function checkNumber(value: FieldValue, config: RangeConfig, mandatory: boolean): Checked {
  const n = value.num1;
  if (!isNumber(n)) return mandatory ? fail('Enter a number.') : pass({ num1: null });
  if (config.total) {
    if (n < 0 || n > config.total) return fail(`Enter a count from 0 to ${config.total}.`);
    return pass({ num1: Math.round((n / config.total) * 1000) / 10 });
  }
  const range = rangeText(config.min, config.max);
  if ((config.min !== null && n < config.min) || (config.max !== null && n > config.max)) {
    return fail(range ? `Enter a number ${range}.` : 'Enter a number.');
  }
  return pass({ num1: n });
}

function formatNumber(value: FieldValue, config: RangeConfig & { unit: string }): string {
  const n = value.num1;
  if (!isNumber(n)) return '';
  if (config.total) return `${shortNumber(n)}%`;
  return withUnit(shortNumber(n), config.unit);
}

function checkPair(value: FieldValue, config: PairConfig, mandatory: boolean): Checked {
  const first = value.num1;
  const second = value.num2;
  const bothLabels = `${config.firstLabel.toLowerCase()} and ${config.secondLabel.toLowerCase()}`;
  if (!isNumber(first) && !isNumber(second)) {
    return mandatory ? fail(`Enter ${bothLabels}.`) : pass({ num1: null, num2: null });
  }
  if (!isNumber(first) || !isNumber(second)) return fail(`Enter both ${bothLabels}.`);
  return pass({ num1: first, num2: second });
}

function formatPair(value: FieldValue, config: PairConfig): string {
  if (!isNumber(value.num1) || !isNumber(value.num2)) return '';
  return withUnit(`${shortNumber(value.num1)} / ${shortNumber(value.num2)}`, config.unit);
}

function checkNote(value: FieldValue, config: NoteConfig, mandatory: boolean): Checked {
  const number = checkNumber(value, config, mandatory);
  if (!number.ok) return number;
  const note = (value.text ?? '').trim();
  if (note.length > NOTE_MAX) return fail(`Keep the note to ${NOTE_MAX} characters.`);
  return pass({ num1: number.value.num1 ?? null, text: note === '' ? null : note });
}

function checkText(value: FieldValue, config: TextConfig, mandatory: boolean): Checked {
  const text = (value.text ?? '').trim();
  if (text === '') return mandatory ? fail('Write an answer.') : pass({ text: null });
  if (text.length > TEXT_MAX) return fail(`Keep the answer to ${TEXT_MAX} characters.`);
  if (!config.multiline && /[\r\n]/.test(text)) return fail('Keep the answer to one line.');
  return pass({ text });
}

function checkYesNo(value: FieldValue, _config: YesNoConfig, mandatory: boolean): Checked {
  if (typeof value.bool !== 'boolean') return mandatory ? fail('Choose yes or no.') : pass({ bool: null });
  return pass({ bool: value.bool });
}

function checkScale(value: FieldValue, config: ScaleConfig, mandatory: boolean): Checked {
  const n = value.num1;
  if (!isNumber(n)) return mandatory ? fail(`Pick a number from ${config.min} to ${config.max}.`) : pass({ num1: null });
  if (!Number.isInteger(n) || n < config.min || n > config.max) {
    return fail(`Pick a whole number from ${config.min} to ${config.max}.`);
  }
  return pass({ num1: n });
}

function checkChoice(value: FieldValue, config: ChoiceConfig, mandatory: boolean): Checked {
  const picked = [...new Set(value.choices ?? [])];
  if (picked.length === 0) return mandatory ? fail('Choose an option.') : pass({ choices: [] });
  if (!config.multiple && picked.length > 1) return fail('Choose one option.');
  for (const choice of picked) {
    const known = config.options.includes(choice) || (config.allowOther && choice === OTHER_CHOICE);
    if (!known) return fail('That option is not on this form.');
  }
  const usesOther = config.allowOther && picked.includes(OTHER_CHOICE);
  const other = (value.text ?? '').trim();
  if (usesOther && other === '') return fail('Say what Other is.');
  return pass({ choices: picked, text: usesOther ? other : null });
}

function checkStars(value: FieldValue, config: StarConfig, mandatory: boolean): Checked {
  const n = value.num1;
  if (!isNumber(n)) return mandatory ? fail('Give a rating.') : pass({ num1: null });
  if (!Number.isInteger(n) || n < 1 || n > config.stars) return fail(`Give a rating from 1 to ${config.stars} stars.`);
  return pass({ num1: n });
}

// The opinion is stored as its position, 1 for the first label.
function checkOpinion(value: FieldValue, config: OpinionConfig, mandatory: boolean): Checked {
  const n = value.num1;
  if (!isNumber(n)) return mandatory ? fail('Choose how you feel.') : pass({ num1: null });
  if (!Number.isInteger(n) || n < 1 || n > config.labels.length) return fail('Choose one of the options.');
  return pass({ num1: n });
}

function checkMedia(value: FieldValue, config: MediaConfig, mandatory: boolean, noun: string): Checked {
  const items = value.media ?? [];
  if (mandatory && items.length === 0) return fail(`Add a ${noun}.`);
  if (config.required > 0 && items.length < config.required) {
    return fail(`Add ${config.required} ${noun}${config.required === 1 ? '' : 's'}.`);
  }
  const cleaned: MediaItem[] = [];
  for (const item of items) {
    if (config.slots.length > 0 && !config.slots.includes(item.slot)) return fail('That spot is not on this form.');
    if (!item.url) return fail(`A ${noun} is missing.`);
    const caption = (item.caption ?? '').trim();
    if (config.captions === 'required' && caption === '') return fail(`Add a caption to each ${noun}.`);
    cleaned.push({ slot: item.slot, url: item.url, caption: config.captions === 'off' || caption === '' ? undefined : caption });
  }
  return pass({ media: cleaned });
}

// Checks one answer against its settings. A field that is not mandatory may be left empty.
export function validateField(type: FieldType, value: FieldValue, config: FieldConfigs[FieldType], mandatory = false): Checked {
  switch (type) {
    case 'number':
      return checkNumber(value, config as NumberConfig, mandatory);
    case 'number_pair':
      return checkPair(value, config as PairConfig, mandatory);
    case 'number_note':
      return checkNote(value, config as NoteConfig, mandatory);
    case 'text':
      return checkText(value, config as TextConfig, mandatory);
    case 'yes_no':
      return checkYesNo(value, config as YesNoConfig, mandatory);
    case 'scale':
      return checkScale(value, config as ScaleConfig, mandatory);
    case 'multiple_choice':
      return checkChoice(value, config as ChoiceConfig, mandatory);
    case 'star_rating':
      return checkStars(value, config as StarConfig, mandatory);
    case 'opinion':
      return checkOpinion(value, config as OpinionConfig, mandatory);
    case 'photo':
      return checkMedia(value, config as MediaConfig, mandatory, 'photo');
    case 'video':
      return checkMedia(value, config as MediaConfig, mandatory, 'video');
  }
}

// The answer as people read it, for the client's history and the coach's tables. Empty when there is no answer.
export function formatField(type: FieldType, value: FieldValue, config: FieldConfigs[FieldType]): string {
  switch (type) {
    case 'number':
      return formatNumber(value, config as NumberConfig);
    case 'number_pair':
      return formatPair(value, config as PairConfig);
    case 'number_note': {
      const c = config as NoteConfig;
      const number = formatNumber(value, { ...c, total: null });
      const note = (value.text ?? '').trim();
      if (number === '') return note;
      return note === '' ? number : `${number} · ${note}`;
    }
    case 'text':
      return (value.text ?? '').trim();
    case 'yes_no':
      return value.bool === true ? 'Yes' : value.bool === false ? 'No' : '';
    case 'scale':
      return isNumber(value.num1) ? `${value.num1}/${(config as ScaleConfig).max}` : '';
    case 'multiple_choice': {
      const picked = value.choices ?? [];
      return picked.map((choice) => (choice === OTHER_CHOICE && value.text ? `Other: ${value.text}` : choice)).join(', ');
    }
    case 'star_rating':
      return isNumber(value.num1) ? `${value.num1} of ${(config as StarConfig).stars} stars` : '';
    case 'opinion': {
      const label = isNumber(value.num1) ? (config as OpinionConfig).labels[value.num1 - 1] : undefined;
      return label ?? '';
    }
    case 'photo':
    case 'video': {
      const count = value.media?.length ?? 0;
      const noun = type;
      return count === 0 ? '' : `${count} ${noun}${count === 1 ? '' : 's'}`;
    }
  }
}
