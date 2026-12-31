import { describe, expect, it } from 'vitest';
import {
  defaultConfig,
  formatField,
  unitProblem,
  validateField,
  type FieldConfigs,
  type FieldType,
  type FieldValue,
} from '@/lib/field-types';

const ok = (type: FieldType, value: FieldValue, config: FieldConfigs[FieldType], mandatory = false) => {
  const result = validateField(type, value, config, mandatory);
  if (!result.ok) throw new Error(`expected ok, got: ${result.error}`);
  return result.value;
};
const error = (type: FieldType, value: FieldValue, config: FieldConfigs[FieldType], mandatory = false) => {
  const result = validateField(type, value, config, mandatory);
  if (result.ok) throw new Error('expected an error');
  return result.error;
};

describe('defaultConfig', () => {
  it('returns a copy, so changing it does not change the defaults', () => {
    const photo = defaultConfig('photo');
    photo.slots.push('Breakfast');
    expect(defaultConfig('photo').slots).toEqual([]);
  });
});

describe('units', () => {
  it('accepts the listed units, "No unit", and a short custom unit', () => {
    expect(unitProblem('')).toBeNull();
    expect(unitProblem('kg')).toBeNull();
    expect(unitProblem('mmHg')).toBeNull();
    expect(unitProblem('steps a day')).toBeNull();
  });

  it('refuses an empty custom unit or one longer than 12 characters', () => {
    expect(unitProblem('   ')).not.toBeNull();
    expect(unitProblem('a very long unit')).not.toBeNull();
  });
});

describe('number', () => {
  const config = { unit: 'kg', min: 30, max: 300, total: null };

  it('accepts a number in range and formats it with its unit', () => {
    expect(ok('number', { num1: 72.5 }, config).num1).toBe(72.5);
    expect(formatField('number', { num1: 72.5 }, config)).toBe('72.5 kg');
  });

  it('refuses a number out of range, and an empty answer when it is mandatory', () => {
    expect(error('number', { num1: 500 }, config)).toBe('Enter a number from 30 to 300.');
    expect(error('number', {}, config, true)).toBe('Enter a number.');
    expect(ok('number', {}, config, false).num1).toBeNull();
  });

  it('turns a count out of a total into a percentage', () => {
    const count = { unit: '', min: null, max: null, total: 8 };
    expect(ok('number', { num1: 6 }, count).num1).toBe(75);
    expect(formatField('number', { num1: 75 }, count)).toBe('75%');
    expect(error('number', { num1: 9 }, count)).toBe('Enter a count from 0 to 8.');
  });
});

describe('number_pair', () => {
  const config = { unit: 'mmHg', firstLabel: 'Systolic', secondLabel: 'Diastolic' };

  it('needs both numbers once one is given, and formats them as a pair', () => {
    expect(error('number_pair', { num1: 120 }, config)).toBe('Enter both systolic and diastolic.');
    expect(formatField('number_pair', { num1: 120, num2: 80 }, config)).toBe('120 / 80 mmHg');
  });
});

describe('number_note', () => {
  const config = { unit: 'hours', min: 0, max: 24, notePrompt: 'How did it feel?' };

  it('keeps a trimmed note, and drops an empty one', () => {
    expect(ok('number_note', { num1: 7, text: '  slept well  ' }, config)).toEqual({ num1: 7, text: 'slept well' });
    expect(ok('number_note', { num1: 7, text: '   ' }, config).text).toBeNull();
    expect(formatField('number_note', { num1: 7, text: 'slept well' }, config)).toBe('7 hours · slept well');
  });
});

describe('text', () => {
  it('keeps one line unless the field is multi-line, and needs an answer when mandatory', () => {
    expect(error('text', { text: 'a\nb' }, { multiline: false })).toBe('Keep the answer to one line.');
    expect(ok('text', { text: 'a\nb' }, { multiline: true }).text).toBe('a\nb');
    expect(error('text', { text: '  ' }, { multiline: false }, true)).toBe('Write an answer.');
  });
});

describe('yes_no', () => {
  it('needs a yes or no when mandatory, and formats the answer', () => {
    expect(error('yes_no', {}, {}, true)).toBe('Choose yes or no.');
    expect(formatField('yes_no', { bool: false }, {})).toBe('No');
    expect(formatField('yes_no', {}, {})).toBe('');
  });
});

describe('scale', () => {
  const config = { min: 1, max: 10 };

  it('takes whole numbers inside the range and formats them out of the top', () => {
    expect(ok('scale', { num1: 7 }, config).num1).toBe(7);
    expect(error('scale', { num1: 7.5 }, config)).toBe('Pick a whole number from 1 to 10.');
    expect(formatField('scale', { num1: 7 }, config)).toBe('7/10');
  });
});

describe('multiple_choice', () => {
  const single = { options: ['Calm', 'Tired', 'Wired'], multiple: false, allowOther: false };
  const many = { options: ['Fatigue', 'Bloating'], multiple: true, allowOther: true };

  it('allows one option only when not multi-select, and only listed options', () => {
    expect(error('multiple_choice', { choices: ['Calm', 'Tired'] }, single)).toBe('Choose one option.');
    expect(error('multiple_choice', { choices: ['Angry'] }, single)).toBe('That option is not on this form.');
    expect(ok('multiple_choice', { choices: ['Calm'] }, single).choices).toEqual(['Calm']);
  });

  it('needs text for Other when Other is offered and chosen', () => {
    expect(error('multiple_choice', { choices: ['Other'] }, many)).toBe('Say what Other is.');
    const kept = ok('multiple_choice', { choices: ['Fatigue', 'Other'], text: ' headaches ' }, many);
    expect(kept).toEqual({ choices: ['Fatigue', 'Other'], text: 'headaches' });
    expect(formatField('multiple_choice', kept, many)).toBe('Fatigue, Other: headaches');
  });
});

describe('star_rating', () => {
  it('takes a whole number of stars up to the maximum', () => {
    expect(error('star_rating', { num1: 6 }, { stars: 5 })).toBe('Give a rating from 1 to 5 stars.');
    expect(formatField('star_rating', { num1: 4 }, { stars: 5 })).toBe('4 of 5 stars');
  });
});

describe('opinion', () => {
  const config = { labels: ['Terrible', 'Poor', 'Okay', 'Good', 'Great'] };

  it('stores the position of the label and formats it back as the label', () => {
    expect(ok('opinion', { num1: 4 }, config).num1).toBe(4);
    expect(formatField('opinion', { num1: 4 }, config)).toBe('Good');
    expect(error('opinion', { num1: 6 }, config)).toBe('Choose one of the options.');
  });
});

describe('photo and video', () => {
  const config = {
    instructions: 'Take them in daylight.',
    slots: ['Breakfast', 'Lunch'],
    required: 2,
    captions: 'required' as const,
    sources: ['camera' as const],
  };

  it('needs the required number of photos, in the listed spots, with captions when they are required', () => {
    const two = [
      { slot: 'Breakfast', url: 'https://example.com/a.jpg', caption: 'Eggs' },
      { slot: 'Lunch', url: 'https://example.com/b.jpg', caption: 'Salad' },
    ];
    expect(ok('photo', { media: two }, config).media).toHaveLength(2);
    expect(error('photo', { media: two.slice(0, 1) }, config)).toBe('Add 2 photos.');
    expect(error('photo', { media: [...two, { slot: 'Dinner', url: 'https://example.com/c.jpg', caption: 'x' }] }, config)).toBe(
      'That spot is not on this form.',
    );
    expect(error('photo', { media: [two[0], { slot: 'Lunch', url: 'https://example.com/b.jpg' }] }, config)).toBe(
      'Add a caption to each photo.',
    );
  });

  it('formats the count, with the right word', () => {
    expect(formatField('video', { media: [{ slot: '', url: 'https://example.com/v.mp4' }] }, { ...config, slots: [] })).toBe('1 video');
    expect(formatField('photo', { media: [] }, config)).toBe('');
  });
});
