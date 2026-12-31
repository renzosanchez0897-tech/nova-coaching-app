import { describe, expect, it } from 'vitest';
import { savedValues, type QuestionDef, type SavedAnswer } from '@/lib/forms';

function question(overrides: Partial<QuestionDef>): QuestionDef {
  return { id: 'q', label: 'Question', type: 'text', required: false, options: [], min: null, max: null, unit: null, ...overrides };
}

function answer(question_id: string, extra: Partial<SavedAnswer>): SavedAnswer {
  return { question_id, value_number: null, value_text: null, value_json: null, ...extra };
}

describe('the saved answers of a day, as the form holds them', () => {
  it('shows each kind of answer under the field name the form reads', () => {
    const questions = [
      question({ id: 'bp', type: 'number_pair' }),
      question({ id: 'e', type: 'number_note' }),
      question({ id: 'y', type: 'yes_no' }),
      question({ id: 's', type: 'scale' }),
      question({ id: 'c', type: 'multiple_choice', options: ['A', 'B'] }),
      question({ id: 't', type: 'text' }),
      question({ id: 'n', type: 'number' }),
    ];
    const answers: SavedAnswer[] = [
      answer('bp', { value_number: 120, value_json: { first: 120, second: 80 } }),
      answer('e', { value_number: 7, value_json: { number: 7, note: 'slept well' } }),
      answer('y', { value_json: false }),
      answer('s', { value_number: 4 }),
      answer('c', { value_json: ['A', 'B'] }),
      answer('t', { value_text: 'hello' }),
      answer('n', { value_number: '72.5' }),
    ];
    expect(savedValues(questions, answers)).toEqual({
      a_bp_first: '120',
      a_bp_second: '80',
      a_e: '7',
      a_e_note: 'slept well',
      a_y: 'no',
      a_s: '4',
      a_c: ['A', 'B'],
      a_t: 'hello',
      a_n: '72.5',
    });
  });

  it('leaves out a question that was not answered, and a question the answers do not match', () => {
    const questions = [question({ id: 'a', type: 'number' }), question({ id: 'b', type: 'text' })];
    expect(savedValues(questions, [answer('a', {})])).toEqual({});
    expect(savedValues(questions, [answer('z', { value_number: 3 })])).toEqual({});
  });
});
