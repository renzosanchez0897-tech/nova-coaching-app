import { isIsoDate } from './dates';
import { OPINION_LABELS, validateField } from './field-types';

// Validation for the forms engine. The database repeats these rules in forms and submit_form, which is the authority.

export const FORM_TYPES = ['check_in', 'daily_habits', 'questionnaire'] as const;
export type FormType = (typeof FORM_TYPES)[number];

// Every question type the database accepts. The older types stay, so forms built before step 3 keep working.
export const QUESTION_TYPES = [
  'number',
  'rating',
  'short_text',
  'long_text',
  'single_choice',
  'multiple_choice',
  'date',
  'number_pair',
  'number_note',
  'text',
  'yes_no',
  'scale',
  'star_rating',
  'opinion',
  'photo',
  'video',
] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];

// The types a coach can pick in the builder. The older types are shown only on forms that already use them.
export const BUILDER_QUESTION_TYPES = [
  'number',
  'number_pair',
  'number_note',
  'text',
  'yes_no',
  'scale',
  'star_rating',
  'opinion',
  'single_choice',
  'multiple_choice',
  'date',
  'photo',
  'video',
] as const;

export const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  number: 'Number',
  number_pair: 'Two numbers (for example blood pressure)',
  number_note: 'Number with a note',
  text: 'Text',
  yes_no: 'Yes or no',
  scale: 'Scale',
  star_rating: 'Stars',
  opinion: 'How it went (five options)',
  single_choice: 'Choose one',
  multiple_choice: 'Choose several',
  date: 'Date',
  photo: 'Photos',
  video: 'Videos',
  rating: 'Rating (older form)',
  short_text: 'Short text (older form)',
  long_text: 'Long text (older form)',
};

export const FORM_LIMITS = {
  title: 80,
  description: 1000,
  label: 200,
  shortText: 200,
  longText: 2000,
  unit: 12,
  options: 20,
  optionLength: 60,
  questions: 6,
  pairLabel: 40,
  notePrompt: 100,
  stars: 10,
  photos: 20,
  photoSpots: 20,
  videos: 5,
  videoSpots: 20,
} as const;

export const FORM_TYPE_LABELS: Record<FormType, string> = {
  check_in: 'Weekly check-in',
  daily_habits: 'Daily log',
  questionnaire: 'Questionnaire',
};

export function isFormType(value: string): value is FormType {
  return (FORM_TYPES as readonly string[]).includes(value);
}

// The default forms (weekly check-in, daily log, welcome questions) belong to the app and cannot be deleted. Any form the coach
// made can be.
export function canDeleteForm(systemKey: string | null | undefined): boolean {
  return systemKey === null || systemKey === undefined || systemKey === '';
}

export function isQuestionType(value: string): value is QuestionType {
  return (QUESTION_TYPES as readonly string[]).includes(value);
}

export function isBuilderQuestionType(value: string): value is QuestionType {
  return (BUILDER_QUESTION_TYPES as readonly string[]).includes(value);
}

export function isChoiceType(type: QuestionType): boolean {
  return type === 'single_choice' || type === 'multiple_choice';
}

// A saved question, as the answer check needs it. The config holds the settings of the newer types.
export type QuestionDef = {
  id: string;
  label: string;
  type: QuestionType;
  required: boolean;
  options: string[];
  min: number | null;
  max: number | null;
  unit: string | null;
  config?: Record<string, unknown>;
};

// One question row from the builder, as typed. Options are comma-separated text.
export type QuestionDraft = {
  row: number;
  label: string;
  type: string;
  required: boolean;
  min: string;
  max: string;
  unit: string;
  options: string;
  labelA?: string;
  labelB?: string;
  prompt?: string;
  multiline?: boolean;
  stars?: string;
  photoCount?: string;
  captions?: string;
};

export type ValidQuestion = {
  label: string;
  type: QuestionType;
  required: boolean;
  min: number | null;
  max: number | null;
  unit: string | null;
  options: string[];
  config?: Record<string, unknown>;
};

export type DraftResult = { ok: true; value: ValidQuestion } | { ok: false; error: string };

// Options are typed as a comma-separated list. Blank items are dropped.
export function parseOptions(text: string): string[] {
  return text
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item !== '');
}

const NUMBER_PATTERN = /^-?\d+(\.\d+)?$/;

function parseBound(text: string): number | null | 'invalid' {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  if (!NUMBER_PATTERN.test(trimmed)) return 'invalid';
  return Number(trimmed);
}

// Reads question rows row0..row(count-1) from the builder. A row with no label is an empty row and is skipped.
export function readQuestionDrafts(formData: FormData, count: number): QuestionDraft[] {
  const text = (key: string) => {
    const value = formData.get(key);
    return typeof value === 'string' ? value : '';
  };
  const drafts: QuestionDraft[] = [];
  for (let row = 0; row < count; row += 1) {
    const label = text(`q${row}Label`).trim();
    if (label === '') continue;
    drafts.push({
      row,
      label,
      type: text(`q${row}Type`),
      required: formData.get(`q${row}Required`) === 'on',
      min: text(`q${row}Min`),
      max: text(`q${row}Max`),
      unit: text(`q${row}Unit`).trim(),
      options: text(`q${row}Options`),
      labelA: text(`q${row}LabelA`).trim(),
      labelB: text(`q${row}LabelB`).trim(),
      prompt: text(`q${row}Prompt`).trim(),
      multiline: formData.get(`q${row}Multiline`) === 'on',
      stars: text(`q${row}Stars`).trim(),
      photoCount: text(`q${row}PhotoCount`).trim(),
      captions: text(`q${row}Captions`).trim(),
    });
  }
  return drafts;
}

// The rows of a builder as the page holds them: every field is text or a checkbox, and the row's place is its index.
export type BuilderRow = Omit<QuestionDraft, 'row'>;

// The weekly check-in builder sends its rows as JSON. This reads them back as readQuestionDrafts reads form rows: a row
// with no label is skipped, and each draft keeps its place in the list (its row), so an error can point at it.
export function draftsFromJson(json: string): QuestionDraft[] {
  const parsed: unknown = JSON.parse(json);
  if (!Array.isArray(parsed)) throw new Error('The questions are not a list.');
  const text = (value: unknown) => {
    if (typeof value === 'number') return String(value);
    return typeof value === 'string' ? value.trim() : '';
  };
  const drafts: QuestionDraft[] = [];
  parsed.forEach((item: unknown, row: number) => {
    if (typeof item !== 'object' || item === null) return;
    const fields = item as Record<string, unknown>;
    const label = text(fields.label);
    if (label === '') return;
    drafts.push({
      row,
      label,
      type: text(fields.type),
      required: fields.required === true,
      min: text(fields.min),
      max: text(fields.max),
      unit: text(fields.unit),
      options: text(fields.options),
      labelA: text(fields.labelA),
      labelB: text(fields.labelB),
      prompt: text(fields.prompt),
      multiline: fields.multiline === true,
      stars: text(fields.stars),
      photoCount: text(fields.photoCount),
      captions: text(fields.captions),
    });
  });
  return drafts;
}

// The settings a newer question type keeps in its config. Blank settings take a plain default.
function settingsFor(type: QuestionType, draft: QuestionDraft): { ok: true; config: Record<string, unknown> } | { ok: false; error: string } {
  switch (type) {
    case 'number_pair': {
      const first = draft.labelA || 'First';
      const second = draft.labelB || 'Second';
      if (first.length > FORM_LIMITS.pairLabel || second.length > FORM_LIMITS.pairLabel) {
        return { ok: false, error: `Keep each label to ${FORM_LIMITS.pairLabel} characters.` };
      }
      return { ok: true, config: { firstLabel: first, secondLabel: second } };
    }
    case 'number_note': {
      const prompt = draft.prompt || 'Add a note';
      if (prompt.length > FORM_LIMITS.notePrompt) {
        return { ok: false, error: `Keep the note prompt to ${FORM_LIMITS.notePrompt} characters.` };
      }
      return { ok: true, config: { notePrompt: prompt } };
    }
    case 'text':
      return { ok: true, config: { multiline: draft.multiline === true } };
    case 'star_rating': {
      const stars = draft.stars === undefined || draft.stars === '' ? 5 : Number(draft.stars);
      if (!Number.isInteger(stars) || stars < 1 || stars > FORM_LIMITS.stars) {
        return { ok: false, error: `Use between 1 and ${FORM_LIMITS.stars} stars.` };
      }
      return { ok: true, config: { stars } };
    }
    case 'photo':
    case 'video': {
      const limit = type === 'video' ? FORM_LIMITS.videos : FORM_LIMITS.photos;
      const count = draft.photoCount === undefined || draft.photoCount === '' ? 0 : Number(draft.photoCount);
      if (!Number.isInteger(count) || count < 0 || count > limit) {
        return { ok: false, error: `Ask for between 0 and ${limit} ${type === 'video' ? 'videos' : 'photos'}.` };
      }
      const captions = draft.captions === undefined || draft.captions === '' ? 'off' : draft.captions;
      if (captions !== 'off' && captions !== 'optional' && captions !== 'required') {
        return { ok: false, error: 'Choose off, optional or required captions.' };
      }
      return { ok: true, config: { count, captions } };
    }
    default:
      return { ok: true, config: {} };
  }
}

export function validateQuestionDraft(draft: QuestionDraft): DraftResult {
  if (draft.label.length > FORM_LIMITS.label) {
    return { ok: false, error: `Keep the question to ${FORM_LIMITS.label} characters.` };
  }
  if (!isQuestionType(draft.type)) {
    return { ok: false, error: 'Choose a question type.' };
  }
  const type = draft.type;
  if (draft.unit.length > FORM_LIMITS.unit) {
    return { ok: false, error: `Keep the unit to ${FORM_LIMITS.unit} characters.` };
  }

  let min = parseBound(draft.min);
  let max = parseBound(draft.max);
  if (min === 'invalid' || max === 'invalid') {
    return { ok: false, error: 'Enter numbers for the minimum and maximum.' };
  }
  // A scale with no bounds runs from 1 to 10.
  if (type === 'scale') {
    if (min === null) min = 1;
    if (max === null) max = 10;
  }
  const hasBounds = min !== null || max !== null;
  const boundable = type === 'number' || type === 'rating' || type === 'scale' || type === 'number_note';
  if (hasBounds && !boundable) {
    return { ok: false, error: 'A minimum and maximum apply to number, scale and number-with-note questions only.' };
  }
  if (type === 'rating' || type === 'scale') {
    if (min === null || max === null || !Number.isInteger(min) || !Number.isInteger(max)) {
      return { ok: false, error: type === 'rating' ? 'A rating needs a whole-number minimum and maximum.' : 'A scale needs whole-number bounds.' };
    }
  }
  if (min !== null && max !== null && min > max) {
    return { ok: false, error: 'The minimum must be less than or equal to the maximum.' };
  }

  let options: string[] = [];
  if (isChoiceType(type)) {
    options = parseOptions(draft.options);
    if (options.length === 0) {
      return { ok: false, error: 'Add at least one option, separated by commas.' };
    }
    if (options.length > FORM_LIMITS.options) {
      return { ok: false, error: `Use up to ${FORM_LIMITS.options} options.` };
    }
    if (options.some((option) => option.length > FORM_LIMITS.optionLength)) {
      return { ok: false, error: `Keep each option to ${FORM_LIMITS.optionLength} characters.` };
    }
    if (new Set(options).size !== options.length) {
      return { ok: false, error: 'Each option must be different.' };
    }
  }

  // A photo or video question's options are its spots (for example Front, Side). They are optional.
  if (type === 'photo' || type === 'video') {
    options = parseOptions(draft.options);
    const spotLimit = type === 'video' ? FORM_LIMITS.videoSpots : FORM_LIMITS.photoSpots;
    if (options.length > spotLimit) {
      return { ok: false, error: `Use up to ${spotLimit} spots.` };
    }
    if (options.some((option) => option.length > FORM_LIMITS.optionLength)) {
      return { ok: false, error: `Keep each spot to ${FORM_LIMITS.optionLength} characters.` };
    }
    if (new Set(options).size !== options.length) {
      return { ok: false, error: 'Each spot must be different.' };
    }
  }

  const settings = settingsFor(type, draft);
  if (!settings.ok) return settings;

  return {
    ok: true,
    value: {
      label: draft.label,
      type,
      required: draft.required,
      min,
      max,
      unit: draft.unit === '' ? null : draft.unit,
      options,
      ...(Object.keys(settings.config).length > 0 ? { config: settings.config } : {}),
    },
  };
}

// Reads one answer per question from a submitted form. Each field is named a_<question id>, and the newer types use
// a few more fields (see readAnswers below). Numbers come back as numbers, choices as a list, the rest as trimmed text.
export function readAnswers(formData: FormData, questions: QuestionDef[]): Record<string, unknown> {
  const answers: Record<string, unknown> = {};
  const raw = (name: string) => {
    const value = formData.get(name);
    return typeof value === 'string' ? value.trim() : '';
  };
  for (const question of questions) {
    const key = `a_${question.id}`;
    switch (question.type) {
      case 'multiple_choice': {
        const picked = formData.getAll(key).filter((value): value is string => typeof value === 'string' && value !== '');
        if (picked.length > 0) answers[question.id] = picked;
        break;
      }
      case 'photo':
      case 'video': {
        // The browser keeps the uploads in one hidden field, as a JSON list of {slot, path, caption}.
        const list = raw(key);
        if (list === '') break;
        try {
          const parsed: unknown = JSON.parse(list);
          if (Array.isArray(parsed)) answers[question.id] = parsed;
        } catch {
          // A field that is not JSON is left out, so the check below asks for the photos again.
        }
        break;
      }
      case 'number_pair': {
        const first = raw(`${key}_first`);
        const second = raw(`${key}_second`);
        if (first === '' && second === '') break;
        answers[question.id] = { first: first === '' ? null : Number(first), second: second === '' ? null : Number(second) };
        break;
      }
      case 'number_note': {
        const number = raw(key);
        const note = raw(`${key}_note`);
        if (number === '' && note === '') break;
        answers[question.id] = {
          number: number === '' ? null : Number(number),
          ...(note === '' ? {} : { note }),
        };
        break;
      }
      case 'yes_no': {
        const choice = raw(key);
        if (choice === 'yes') answers[question.id] = true;
        if (choice === 'no') answers[question.id] = false;
        break;
      }
      case 'number':
      case 'rating':
      case 'scale':
      case 'star_rating':
      case 'opinion': {
        const text = raw(key);
        if (text !== '') answers[question.id] = Number(text);
        break;
      }
      default: {
        const text = raw(key);
        if (text !== '') answers[question.id] = text;
      }
    }
  }
  return answers;
}

export type AnswerCheck = { ok: true } | { ok: false; errors: Record<string, string> };

// One saved answer as a short line for a coach's list: a number with its unit, a pair, a yes or no, a list, or text.
// The question type tells a photo answer from a video answer.
export function describeAnswer(
  answer: { value_number: number | string | null; value_text: string | null; value_json: unknown },
  questionType?: QuestionType,
): string {
  const json = answer.value_json;
  if (typeof json === 'boolean') return json ? 'Yes' : 'No';
  if (Array.isArray(json) && json.some((item) => typeof item === 'object' && item !== null && 'path' in item)) {
    const count = json.length;
    const noun = questionType === 'video' ? 'video' : 'photo';
    const spots = json
      .map((item) => (typeof item === 'object' && item !== null ? (item as { slot?: unknown }).slot : undefined))
      .filter((slot): slot is string => typeof slot === 'string' && slot !== '');
    return `${count} ${noun}${count === 1 ? '' : 's'}${spots.length > 0 ? ` (${spots.join(', ')})` : ''}`;
  }
  if (Array.isArray(json)) return json.filter((item): item is string => typeof item === 'string').join(', ');
  const unit = json && typeof json === 'object' && typeof (json as Record<string, unknown>).unit === 'string' ? ` ${(json as Record<string, string>).unit}` : '';
  if (json && typeof json === 'object') {
    const object = json as Record<string, unknown>;
    if ('first' in object || 'second' in object) return `${object.first ?? '-'} / ${object.second ?? '-'}`;
    if ('number' in object) {
      const note = typeof object.note === 'string' && object.note !== '' ? ` · ${object.note}` : '';
      return `${object.number ?? '-'}${note}`;
    }
  }
  if (answer.value_number !== null) return `${answer.value_number}${unit}`;
  return answer.value_text ?? '';
}

export type SavedAnswer = {
  question_id: string | null;
  value_number: number | string | null;
  value_text: string | null;
  value_json: unknown;
};

// The saved answers of one day, as the form's fields hold them, so an opened form shows what was answered before.
// Each value goes under the field name readAnswers reads (a_<question id>, plus _first, _second or _note).
export function savedValues(questions: QuestionDef[], answers: SavedAnswer[]): Record<string, string | string[]> {
  const byQuestion = new Map<string, SavedAnswer>();
  for (const answer of answers) {
    if (answer.question_id !== null) byQuestion.set(answer.question_id, answer);
  }
  const values: Record<string, string | string[]> = {};
  for (const question of questions) {
    const answer = byQuestion.get(question.id);
    if (!answer) continue;
    const key = `a_${question.id}`;
    const json = answer.value_json;
    switch (question.type) {
      case 'number_pair': {
        const pair = (json ?? {}) as Record<string, unknown>;
        if (typeof pair.first === 'number') values[`${key}_first`] = String(pair.first);
        if (typeof pair.second === 'number') values[`${key}_second`] = String(pair.second);
        break;
      }
      case 'number_note': {
        const note = (json ?? {}) as Record<string, unknown>;
        if (typeof note.number === 'number') values[key] = String(note.number);
        if (typeof note.note === 'string') values[`${key}_note`] = note.note;
        break;
      }
      case 'photo':
      case 'video':
        // The uploads go back into the hidden field as the same JSON list the browser sends.
        if (Array.isArray(json)) values[key] = JSON.stringify(json);
        break;
      case 'yes_no':
        if (typeof json === 'boolean') values[key] = json ? 'yes' : 'no';
        break;
      case 'multiple_choice':
        if (Array.isArray(json)) values[key] = json.filter((item): item is string => typeof item === 'string');
        break;
      case 'number':
      case 'rating':
      case 'scale':
      case 'star_rating':
      case 'opinion':
        if (answer.value_number !== null) values[key] = String(answer.value_number);
        break;
      default:
        if (answer.value_text !== null) values[key] = answer.value_text;
    }
  }
  return values;
}

function isEmptyAnswer(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (typeof value === 'string') return value.trim() === '';
  if (Array.isArray(value)) return value.length === 0;
  return false;
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' ? value : null;
}

function textOr(value: unknown, fallback: string): string {
  return typeof value === 'string' && value !== '' ? value : fallback;
}

// The photos or videos of a media question: enough of them, each one a path of the client's own upload, in a listed
// spot, with a caption where captions are required. The database checks the same things again, and that the upload is there.
function mediaError(question: QuestionDef, value: unknown): string | null {
  const settings = question.config ?? {};
  const count = typeof settings.count === 'number' ? settings.count : 0;
  const captions = typeof settings.captions === 'string' ? settings.captions : 'off';
  const isVideo = question.type === 'video';
  const noun = isVideo ? 'video' : 'photo';
  const limit = isVideo ? FORM_LIMITS.videos : FORM_LIMITS.photos;
  if (!Array.isArray(value)) return `Add the ${noun}s.`;
  if (value.length < count) return count === 1 ? `Add a ${noun}.` : `Add ${count} ${noun}s.`;
  if (value.length > limit) return `Use up to ${limit} ${noun}s.`;
  for (const item of value) {
    if (typeof item !== 'object' || item === null || typeof (item as { path?: unknown }).path !== 'string') {
      return `A ${noun} did not arrive. Try again.`;
    }
    const upload = item as { slot?: unknown; caption?: unknown };
    if (question.options.length > 0 && (typeof upload.slot !== 'string' || !question.options.includes(upload.slot))) {
      return `Choose a spot for each ${noun}.`;
    }
    if (captions === 'required' && (typeof upload.caption !== 'string' || upload.caption.trim() === '')) {
      return `Add a caption to each ${noun}.`;
    }
  }
  return null;
}

// The newer types are checked by the shared rules in field-types, so the app and the database read the same rules.
function registryError(question: QuestionDef, value: unknown): string | null {
  const settings = question.config ?? {};
  const required = question.required;
  const outcome = (result: ReturnType<typeof validateField>) => (result.ok ? null : result.error);
  const isObject = typeof value === 'object' && value !== null && !Array.isArray(value);

  switch (question.type) {
    case 'number_pair': {
      if (!isObject) return 'Enter both numbers.';
      const pair = value as Record<string, unknown>;
      return outcome(
        validateField(
          'number_pair',
          { num1: asNumber(pair.first), num2: asNumber(pair.second) },
          { unit: question.unit ?? '', firstLabel: textOr(settings.firstLabel, 'First'), secondLabel: textOr(settings.secondLabel, 'Second') },
          required,
        ),
      );
    }
    case 'number_note': {
      if (!isObject) return 'Enter a number.';
      const note = value as Record<string, unknown>;
      if (typeof note.number !== 'number') return 'Enter a number.';
      return outcome(
        validateField(
          'number_note',
          { num1: note.number, text: typeof note.note === 'string' ? note.note : null },
          { unit: question.unit ?? '', min: question.min, max: question.max, notePrompt: textOr(settings.notePrompt, 'Add a note') },
          required,
        ),
      );
    }
    case 'text':
      if (typeof value !== 'string') return 'Write an answer.';
      return outcome(validateField('text', { text: value }, { multiline: settings.multiline === true }, required));
    case 'yes_no':
      if (typeof value !== 'boolean') return 'Choose yes or no.';
      return outcome(validateField('yes_no', { bool: value }, {}, required));
    case 'scale':
      if (typeof value !== 'number') return 'Pick a whole number.';
      return outcome(validateField('scale', { num1: value }, { min: question.min ?? 1, max: question.max ?? 10 }, required));
    case 'star_rating':
      if (typeof value !== 'number') return 'Give a rating.';
      return outcome(validateField('star_rating', { num1: value }, { stars: typeof settings.stars === 'number' ? settings.stars : 5 }, required));
    case 'opinion':
      if (typeof value !== 'number') return 'Choose how it went.';
      return outcome(validateField('opinion', { num1: value }, { labels: OPINION_LABELS }, required));
    default:
      return null;
  }
}

// Checks answers against the questions. Errors are keyed by question id.
export function validateAnswers(questions: QuestionDef[], answers: Record<string, unknown>): AnswerCheck {
  const errors: Record<string, string> = {};
  for (const question of questions) {
    const value = answers[question.id];
    if (isEmptyAnswer(value)) {
      if (question.required) errors[question.id] = 'Answer this question.';
      continue;
    }
    const unitText = question.unit ? ` ${question.unit}` : '';
    switch (question.type) {
      case 'number':
      case 'rating': {
        if (typeof value !== 'number' || !Number.isFinite(value)) {
          errors[question.id] = 'Enter a number.';
          break;
        }
        if (question.type === 'rating' && !Number.isInteger(value)) {
          errors[question.id] = 'Enter a whole number.';
          break;
        }
        if ((question.min !== null && value < question.min) || (question.max !== null && value > question.max)) {
          errors[question.id] =
            question.type === 'rating'
              ? `Choose a rating from ${question.min} to ${question.max}.`
              : `Enter a number from ${question.min} to ${question.max}${unitText}.`;
        }
        break;
      }
      case 'short_text':
        if (typeof value !== 'string' || value.length > FORM_LIMITS.shortText) {
          errors[question.id] = `Keep the answer to ${FORM_LIMITS.shortText} characters.`;
        }
        break;
      case 'long_text':
        if (typeof value !== 'string' || value.length > FORM_LIMITS.longText) {
          errors[question.id] = `Keep the answer to ${FORM_LIMITS.longText} characters.`;
        }
        break;
      case 'date':
        if (typeof value !== 'string' || !isIsoDate(value)) {
          errors[question.id] = 'Enter a date.';
        }
        break;
      case 'single_choice':
        if (typeof value !== 'string' || !question.options.includes(value)) {
          errors[question.id] = 'Choose one of the options.';
        }
        break;
      case 'multiple_choice':
        if (!Array.isArray(value) || value.some((item) => typeof item !== 'string' || !question.options.includes(item))) {
          errors[question.id] = 'Choose from the options.';
        }
        break;
      case 'photo':
      case 'video': {
        const error = mediaError(question, value);
        if (error) errors[question.id] = error;
        break;
      }
      case 'number_pair':
      case 'number_note':
      case 'text':
      case 'yes_no':
      case 'scale':
      case 'star_rating':
      case 'opinion': {
        const error = registryError(question, value);
        if (error) errors[question.id] = error;
        break;
      }
    }
  }
  return Object.keys(errors).length === 0 ? { ok: true } : { ok: false, errors };
}
