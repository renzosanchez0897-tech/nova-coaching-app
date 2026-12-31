import { describe, expect, it } from 'vitest';
import { draftsFromJson } from '@/lib/forms';

describe('reading the weekly check-in builder rows', () => {
  it('keeps each row at its place and skips the rows with no label', () => {
    const json = JSON.stringify([
      { label: 'Weight', type: 'number', required: true, min: '20', max: 500, unit: 'kg' },
      { label: '   ', type: 'text' },
      { label: 'Energy', type: 'scale', min: 1, max: 5, required: false },
    ]);
    const drafts = draftsFromJson(json);
    expect(drafts.map((draft) => [draft.row, draft.label, draft.type, draft.min, draft.max, draft.required])).toEqual([
      [0, 'Weight', 'number', '20', '500', true],
      [2, 'Energy', 'scale', '1', '5', false],
    ]);
  });

  it('reads the settings of the newer types as text and checkboxes', () => {
    const drafts = draftsFromJson(
      JSON.stringify([
        { label: 'Blood pressure', type: 'number_pair', labelA: 'Systolic', labelB: 'Diastolic', unit: 'mmHg' },
        { label: 'Notes', type: 'text', multiline: true },
        { label: 'Rating', type: 'star_rating', stars: 5 },
      ]),
    );
    expect(drafts[0]).toMatchObject({ labelA: 'Systolic', labelB: 'Diastolic', unit: 'mmHg' });
    expect(drafts[1]).toMatchObject({ multiline: true });
    expect(drafts[2]).toMatchObject({ stars: '5' });
  });

  it('refuses a list that is not a list', () => {
    expect(() => draftsFromJson('{"label":"Weight"}')).toThrow('not a list');
    expect(() => draftsFromJson('not json')).toThrow();
  });
});
