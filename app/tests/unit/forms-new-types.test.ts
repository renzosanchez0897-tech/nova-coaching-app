import { describe, expect, it } from 'vitest';
import { readAnswers, validateAnswers, validateQuestionDraft, type QuestionDef, type QuestionDraft } from '@/lib/forms';

function question(overrides: Partial<QuestionDef>): QuestionDef {
  return { id: 'q1', label: 'Question', type: 'text', required: false, options: [], min: null, max: null, unit: null, ...overrides };
}

function draft(overrides: Partial<QuestionDraft>): QuestionDraft {
  return { row: 0, label: 'Question', type: 'text', required: false, min: '', max: '', unit: '', options: '', ...overrides };
}

describe('reading the answers of the newer types', () => {
  it('reads a pair of numbers, and leaves out a pair with nothing in it', () => {
    const data = new FormData();
    data.set('a_bp_first', '120');
    data.set('a_bp_second', '80');
    const questions = [question({ id: 'bp', type: 'number_pair' }), question({ id: 'empty', type: 'number_pair' })];
    expect(readAnswers(data, questions)).toEqual({ bp: { first: 120, second: 80 } });
  });

  it('reads a number with a note, and a number without one', () => {
    const data = new FormData();
    data.set('a_e', '7');
    data.set('a_e_note', ' slept well ');
    data.set('a_f', '5');
    const questions = [question({ id: 'e', type: 'number_note' }), question({ id: 'f', type: 'number_note' })];
    expect(readAnswers(data, questions)).toEqual({ e: { number: 7, note: 'slept well' }, f: { number: 5 } });
  });

  it('reads yes or no as true or false, and the scale, stars and opinion as numbers', () => {
    const data = new FormData();
    data.set('a_y', 'no');
    data.set('a_s', '4');
    data.set('a_r', '5');
    data.set('a_o', '2');
    const questions = [
      question({ id: 'y', type: 'yes_no' }),
      question({ id: 's', type: 'scale' }),
      question({ id: 'r', type: 'star_rating' }),
      question({ id: 'o', type: 'opinion' }),
    ];
    expect(readAnswers(data, questions)).toEqual({ y: false, s: 4, r: 5, o: 2 });
  });
});

describe('checking the answers of the newer types', () => {
  it('needs both halves of a pair once one is given', () => {
    const pair = question({ id: 'bp', type: 'number_pair', required: false, config: { firstLabel: 'Systolic', secondLabel: 'Diastolic' } });
    const result = validateAnswers([pair], { bp: { first: 120, second: null } });
    expect(result).toEqual({ ok: false, errors: { bp: 'Enter both systolic and diastolic.' } });
    expect(validateAnswers([pair], { bp: { first: 120, second: 80 } })).toEqual({ ok: true });
  });

  it('needs the number of a number with a note, and keeps it in range', () => {
    const note = question({ id: 'e', type: 'number_note', min: 0, max: 10, config: { notePrompt: 'How did it feel?' } });
    expect(validateAnswers([note], { e: { note: 'tired' } })).toEqual({ ok: false, errors: { e: 'Enter a number.' } });
    expect(validateAnswers([note], { e: { number: 11 } }).ok).toBe(false);
    expect(validateAnswers([note], { e: { number: 6, note: 'fine' } })).toEqual({ ok: true });
  });

  it('keeps a one-line text answer on one line, unless it is multi-line', () => {
    expect(validateAnswers([question({ id: 't', type: 'text', config: { multiline: false } })], { t: 'a\nb' }).ok).toBe(false);
    expect(validateAnswers([question({ id: 't', type: 'text', config: { multiline: true } })], { t: 'a\nb' })).toEqual({ ok: true });
  });

  it('needs yes or no to be a yes or a no', () => {
    const yesNo = question({ id: 'y', type: 'yes_no', required: true });
    expect(validateAnswers([yesNo], { y: 'maybe' })).toEqual({ ok: false, errors: { y: 'Choose yes or no.' } });
    expect(validateAnswers([yesNo], { y: false })).toEqual({ ok: true });
  });

  it('keeps a scale to whole numbers in its range, and a scale with no bounds runs from 1 to 10', () => {
    const scale = question({ id: 's', type: 'scale', min: 1, max: 10, required: true });
    expect(validateAnswers([scale], { s: 7.5 }).ok).toBe(false);
    expect(validateAnswers([scale], { s: 11 }).ok).toBe(false);
    expect(validateAnswers([scale], { s: 10 })).toEqual({ ok: true });
  });

  it('keeps stars to the number set, and the opinion to five', () => {
    expect(validateAnswers([question({ id: 'r', type: 'star_rating', config: { stars: 5 } })], { r: 6 }).ok).toBe(false);
    expect(validateAnswers([question({ id: 'o', type: 'opinion' })], { o: 6 }).ok).toBe(false);
    expect(validateAnswers([question({ id: 'o', type: 'opinion' })], { o: 5 })).toEqual({ ok: true });
  });
});

describe('the builder settings of the newer types', () => {
  it('gives a scale the bounds 1 to 10 when none are typed', () => {
    const result = validateQuestionDraft(draft({ type: 'scale' }));
    expect(result).toMatchObject({ ok: true, value: { min: 1, max: 10 } });
  });

  it('gives a pair and a note their default labels and prompt', () => {
    const pair = validateQuestionDraft(draft({ type: 'number_pair', unit: 'mmHg' }));
    expect(pair).toMatchObject({ ok: true, value: { config: { firstLabel: 'First', secondLabel: 'Second' } } });
    const note = validateQuestionDraft(draft({ type: 'number_note' }));
    expect(note).toMatchObject({ ok: true, value: { config: { notePrompt: 'Add a note' } } });
  });

  it('refuses more stars than the limit, and keeps the default of five', () => {
    expect(validateQuestionDraft(draft({ type: 'star_rating', stars: '11' })).ok).toBe(false);
    expect(validateQuestionDraft(draft({ type: 'star_rating' }))).toMatchObject({ ok: true, value: { config: { stars: 5 } } });
  });

  it('leaves out the config of a question that has no settings', () => {
    const result = validateQuestionDraft(draft({ type: 'number', min: '0', max: '10' }));
    expect(result).toEqual({
      ok: true,
      value: { label: 'Question', type: 'number', required: false, min: 0, max: 10, unit: null, options: [] },
    });
  });
});
