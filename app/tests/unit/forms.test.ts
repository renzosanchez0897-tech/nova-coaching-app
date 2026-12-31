import { describe, expect, it } from 'vitest';
import {
  parseOptions,
  readAnswers,
  readQuestionDrafts,
  validateAnswers,
  validateQuestionDraft,
  type QuestionDef,
  type QuestionDraft,
} from '@/lib/forms';
import { WEIGHT_RANGE, ENERGY_MIN, ENERGY_MAX } from '@/lib/checkin';

function question(overrides: Partial<QuestionDef>): QuestionDef {
  return { id: 'q1', label: 'Question', type: 'short_text', required: false, options: [], min: null, max: null, unit: null, ...overrides };
}

function draft(overrides: Partial<QuestionDraft>): QuestionDraft {
  return { row: 0, label: 'Question', type: 'short_text', required: false, min: '', max: '', unit: '', options: '', ...overrides };
}

describe('number answers: weight 20 to 500 kg (the check-in range)', () => {
  const weight = question({
    id: 'w',
    type: 'number',
    required: true,
    min: WEIGHT_RANGE.kg.min,
    max: WEIGHT_RANGE.kg.max,
    unit: 'kg',
  });

  it('accepts the two ends of the range', () => {
    expect(validateAnswers([weight], { w: 20 }).ok).toBe(true);
    expect(validateAnswers([weight], { w: 500 }).ok).toBe(true);
  });

  it('refuses just below and just above the range, with the unit in the message', () => {
    const below = validateAnswers([weight], { w: 19.9 });
    expect(below).toEqual({ ok: false, errors: { w: 'Enter a number from 20 to 500 kg.' } });
    expect(validateAnswers([weight], { w: 500.1 }).ok).toBe(false);
  });

  it('refuses text where a number belongs', () => {
    expect(validateAnswers([weight], { w: 'heavy' })).toEqual({ ok: false, errors: { w: 'Enter a number.' } });
  });
});

describe('rating answers: energy 1 to 5 (the check-in range)', () => {
  const energy = question({ id: 'e', type: 'rating', required: true, min: ENERGY_MIN, max: ENERGY_MAX });

  it('accepts 1 and 5', () => {
    expect(validateAnswers([energy], { e: 1 }).ok).toBe(true);
    expect(validateAnswers([energy], { e: 5 }).ok).toBe(true);
  });

  it('refuses 0 and 6 and a fraction', () => {
    expect(validateAnswers([energy], { e: 0 }).ok).toBe(false);
    expect(validateAnswers([energy], { e: 6 }).ok).toBe(false);
    expect(validateAnswers([energy], { e: 2.5 })).toEqual({ ok: false, errors: { e: 'Enter a whole number.' } });
  });
});

describe('choice answers must come from the options', () => {
  const pick = question({ id: 'p', type: 'single_choice', options: ['Yes', 'No'] });
  const many = question({ id: 'm', type: 'multiple_choice', options: ['Yes', 'No', 'Maybe'] });

  it('accepts one listed option and refuses an unlisted one', () => {
    expect(validateAnswers([pick], { p: 'Yes' }).ok).toBe(true);
    expect(validateAnswers([pick], { p: 'Maybe' })).toEqual({ ok: false, errors: { p: 'Choose one of the options.' } });
  });

  it('accepts listed options together and refuses a list with an unlisted one', () => {
    expect(validateAnswers([many], { m: ['Yes', 'No'] }).ok).toBe(true);
    expect(validateAnswers([many], { m: ['Yes', 'Other'] })).toEqual({ ok: false, errors: { m: 'Choose from the options.' } });
  });
});

describe('a missing required answer', () => {
  it('is refused, and a blank text counts as missing', () => {
    const required = question({ id: 'r', required: true });
    expect(validateAnswers([required], {})).toEqual({ ok: false, errors: { r: 'Answer this question.' } });
    expect(validateAnswers([required], { r: '   ' })).toEqual({ ok: false, errors: { r: 'Answer this question.' } });
    expect(validateAnswers([required], { r: [] }).ok).toBe(false);
  });

  it('is fine for an optional question', () => {
    expect(validateAnswers([question({ id: 'o', required: false })], {}).ok).toBe(true);
  });
});

describe('dates and text length', () => {
  it('accepts a real date and refuses one that does not exist', () => {
    const when = question({ id: 'd', type: 'date' });
    expect(validateAnswers([when], { d: '2026-11-12' }).ok).toBe(true);
    expect(validateAnswers([when], { d: '2026-02-30' }).ok).toBe(false);
  });

  it('refuses a short text over 200 characters', () => {
    expect(validateAnswers([question({ id: 's' })], { s: 'a'.repeat(201) }).ok).toBe(false);
  });
});

describe('question builder rules', () => {
  it('accepts a number question with a range and a unit', () => {
    const result = validateQuestionDraft(draft({ type: 'number', min: '20', max: '500', unit: 'kg' }));
    expect(result).toEqual({
      ok: true,
      value: { label: 'Question', type: 'number', required: false, min: 20, max: 500, unit: 'kg', options: [] },
    });
  });

  it('refuses a rating without both bounds', () => {
    expect(validateQuestionDraft(draft({ type: 'rating', min: '1' }))).toEqual({
      ok: false,
      error: 'A rating needs a whole-number minimum and maximum.',
    });
  });

  it('refuses a minimum above the maximum and text that is not a number', () => {
    expect(validateQuestionDraft(draft({ type: 'number', min: '10', max: '5' })).ok).toBe(false);
    expect(validateQuestionDraft(draft({ type: 'number', min: 'abc' })).ok).toBe(false);
  });

  it('refuses a bound on a text question', () => {
    expect(validateQuestionDraft(draft({ type: 'short_text', min: '1' })).ok).toBe(false);
  });

  it('refuses a choice question with no options, or with a repeated option', () => {
    expect(validateQuestionDraft(draft({ type: 'single_choice', options: ' , ' })).ok).toBe(false);
    expect(validateQuestionDraft(draft({ type: 'multiple_choice', options: 'Yes, Yes' })).ok).toBe(false);
  });

  it('keeps the options of a choice question, trimmed and without blanks', () => {
    const result = validateQuestionDraft(draft({ type: 'multiple_choice', options: ' Yes , No ,, Maybe ' }));
    expect(result.ok && result.value.options).toEqual(['Yes', 'No', 'Maybe']);
  });

  it('parses comma-separated options', () => {
    expect(parseOptions('a, b,, c ')).toEqual(['a', 'b', 'c']);
  });
});

describe('reading the builder and the answers from form data', () => {
  it('skips rows with no label and reads the required box', () => {
    const data = new FormData();
    data.set('q0Label', 'Weight');
    data.set('q0Type', 'number');
    data.set('q0Required', 'on');
    data.set('q1Label', '   ');
    data.set('q1Type', 'number');
    data.set('q2Label', 'Mood');
    data.set('q2Type', 'rating');
    const drafts = readQuestionDrafts(data, 3);
    expect(drafts.map((row) => [row.row, row.label, row.required])).toEqual([
      [0, 'Weight', true],
      [2, 'Mood', false],
    ]);
  });

  it('reads one answer per question, numbers as numbers and choices as a list', () => {
    const questions = [
      question({ id: 'n', type: 'number' }),
      question({ id: 'c', type: 'multiple_choice', options: ['A', 'B'] }),
      question({ id: 't', type: 'short_text' }),
    ];
    const data = new FormData();
    data.set('a_n', '72.5');
    data.append('a_c', 'A');
    data.append('a_c', 'B');
    data.set('a_t', '  hello  ');
    expect(readAnswers(data, questions)).toEqual({ n: 72.5, c: ['A', 'B'], t: 'hello' });
  });
});
