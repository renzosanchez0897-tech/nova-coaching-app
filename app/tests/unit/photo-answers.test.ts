import { describe, expect, it } from 'vitest';
import { describeAnswer, readAnswers, savedValues, validateAnswers, validateQuestionDraft, type QuestionDef, type QuestionDraft } from '@/lib/forms';

function photoQuestion(overrides: Partial<QuestionDef> = {}): QuestionDef {
  return {
    id: 'p',
    label: 'Progress photos',
    type: 'photo',
    required: true,
    options: ['Front', 'Side'],
    min: null,
    max: null,
    unit: null,
    config: { count: 1, captions: 'required' },
    ...overrides,
  };
}

const photo = (slot: string, path = 'acc/cli/a.jpg', caption = 'morning') => ({ slot, path, caption });

describe('reading photo answers from the form', () => {
  it('reads the JSON list the browser keeps in the hidden field', () => {
    const data = new FormData();
    data.set('a_p', JSON.stringify([photo('Front')]));
    expect(readAnswers(data, [photoQuestion()])).toEqual({ p: [photo('Front')] });
  });

  it('leaves out a field that is not a list, so the check asks for the photos again', () => {
    const data = new FormData();
    data.set('a_p', 'not json');
    expect(readAnswers(data, [photoQuestion()])).toEqual({});
  });
});

describe('checking photo answers', () => {
  it('needs the number of photos asked for', () => {
    expect(validateAnswers([photoQuestion()], { p: [] })).toEqual({ ok: false, errors: { p: 'Answer this question.' } });
    expect(validateAnswers([photoQuestion({ config: { count: 2, captions: 'off' }, required: false })], { p: [photo('Front')] })).toEqual({
      ok: false,
      errors: { p: 'Add 2 photos.' },
    });
  });

  it('needs a listed spot, and a caption where captions are required', () => {
    expect(validateAnswers([photoQuestion()], { p: [photo('Back')] })).toEqual({ ok: false, errors: { p: 'Choose a spot for each photo.' } });
    expect(validateAnswers([photoQuestion()], { p: [photo('Front', 'acc/cli/a.jpg', '  ')] })).toEqual({
      ok: false,
      errors: { p: 'Add a caption to each photo.' },
    });
    expect(validateAnswers([photoQuestion()], { p: [photo('Front')] })).toEqual({ ok: true });
  });

  it('accepts photos without spots or captions when the question has none', () => {
    const plain = photoQuestion({ options: [], config: { count: 0, captions: 'off' }, required: false });
    expect(validateAnswers([plain], { p: [{ path: 'acc/cli/a.jpg' }] })).toEqual({ ok: true });
  });
});

describe('the builder settings of a photo question', () => {
  const draft = (overrides: Partial<QuestionDraft>): QuestionDraft => ({
    row: 0,
    label: 'Progress photos',
    type: 'photo',
    required: false,
    min: '',
    max: '',
    unit: '',
    options: 'Front, Side',
    ...overrides,
  });

  it('reads the spots, the number of photos and the captions', () => {
    const result = validateQuestionDraft(draft({ photoCount: '2', captions: 'required' }));
    expect(result).toMatchObject({ ok: true, value: { options: ['Front', 'Side'], config: { count: 2, captions: 'required' } } });
  });

  it('keeps the defaults: no photo count and no captions', () => {
    expect(validateQuestionDraft(draft({}))).toMatchObject({ ok: true, value: { config: { count: 0, captions: 'off' } } });
  });

  it('refuses a count above twenty and an unknown caption setting', () => {
    expect(validateQuestionDraft(draft({ photoCount: '21' })).ok).toBe(false);
    expect(validateQuestionDraft(draft({ captions: 'maybe' })).ok).toBe(false);
  });
});

function videoQuestion(overrides: Partial<QuestionDef> = {}): QuestionDef {
  return { ...photoQuestion({ id: 'v', label: 'Walk video', type: 'video', options: ['Front'] }), ...overrides };
}

const clip = (slot: string, path = 'acc/cli/walk.mp4') => ({ slot, path, caption: '' });

describe('video answers, next to the photos', () => {
  it('reads the list of clips and checks each clip like a photo: a listed spot, a path of the client', () => {
    const data = new FormData();
    data.set('a_v', JSON.stringify([clip('Front')]));
    expect(readAnswers(data, [videoQuestion({ config: { count: 1, captions: 'off' } })])).toEqual({ v: [clip('Front')] });
    expect(validateAnswers([videoQuestion({ config: { count: 1, captions: 'off' } })], { v: [clip('Back')] })).toEqual({
      ok: false,
      errors: { v: 'Choose a spot for each video.' },
    });
  });

  it('asks for at least the number of videos required, and at most five', () => {
    const asked = videoQuestion({ config: { count: 2, captions: 'off' }, required: false });
    expect(validateAnswers([asked], { v: [clip('Front')] })).toEqual({ ok: false, errors: { v: 'Add 2 videos.' } });
    const many = Array.from({ length: 6 }, () => clip('Front'));
    expect(validateAnswers([videoQuestion({ config: { count: 0, captions: 'off' }, required: false })], { v: many })).toEqual({
      ok: false,
      errors: { v: 'Use up to 5 videos.' },
    });
  });

  it('names a video in the coach list, not a photo', () => {
    expect(describeAnswer({ value_number: null, value_text: null, value_json: [clip('Front'), clip('Side')] }, 'video')).toBe('2 videos (Front, Side)');
    expect(describeAnswer({ value_number: null, value_text: null, value_json: [clip('Front')] }, 'video')).toBe('1 video (Front)');
    expect(describeAnswer({ value_number: null, value_text: null, value_json: [clip('Front')] }, 'photo')).toBe('1 photo (Front)');
  });

  it('keeps the saved clips when the form opens again', () => {
    const values = savedValues([videoQuestion()], [{ question_id: 'v', value_number: null, value_text: null, value_json: [clip('Front')] }]);
    expect(values).toEqual({ a_v: JSON.stringify([clip('Front')]) });
  });

  it('keeps the settings of a video question in the builder: a count and the captions', () => {
    const draft: QuestionDraft = { row: 0, label: 'Walk video', type: 'video', required: false, min: '', max: '', unit: '', options: 'Front', photoCount: '1', captions: 'optional' };
    expect(validateQuestionDraft(draft)).toMatchObject({ ok: true, value: { type: 'video', options: ['Front'], config: { count: 1, captions: 'optional' } } });
    expect(validateQuestionDraft({ ...draft, photoCount: '6' }).ok).toBe(false);
  });
});

describe('showing photo answers', () => {
  it('describes the photos by count and spot for the coach', () => {
    expect(describeAnswer({ value_number: null, value_text: null, value_json: [photo('Front'), photo('Side')] })).toBe('2 photos (Front, Side)');
    expect(describeAnswer({ value_number: null, value_text: null, value_json: [{ path: 'acc/cli/a.jpg' }] })).toBe('1 photo');
  });

  it('keeps the saved photos when the form opens again', () => {
    const values = savedValues([photoQuestion()], [{ question_id: 'p', value_number: null, value_text: null, value_json: [photo('Front')] }]);
    expect(values).toEqual({ a_p: JSON.stringify([photo('Front')]) });
  });
});
