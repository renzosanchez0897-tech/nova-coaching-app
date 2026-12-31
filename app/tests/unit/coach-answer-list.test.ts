import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { AnswerList } from '@/components/answer-list';
import { loadFormSubmissionLines } from '@/lib/coach-form-reads';

// The coach reads a client's welcome answers with each question apart from its answer, in the form's order. They used to
// run together on one line ("Do you have any injuries? Tell us where and what happened.: none").

type Result = { data: unknown; error: null };

function fakeSupabase(tables: Record<string, unknown>) {
  const chain = (table: string) => {
    const result: Result = { data: tables[table] ?? null, error: null };
    const self: Record<string, unknown> = {};
    for (const method of ['select', 'in', 'eq', 'gte', 'order', 'limit']) self[method] = () => self;
    self.maybeSingle = async () => result;
    self.then = (resolve: (value: Result) => unknown) => Promise.resolve(result).then(resolve);
    return self;
  };
  return { from: (table: string) => chain(table) };
}

const supabase = fakeSupabase({
  form_submissions: [
    { id: 'sub-1', client_id: 'client-1', form_id: 'form-1', for_date: '2026-12-22', submitted_at: '2026-12-22T19:00:00Z', reviewed_at: null },
  ],
  form_questions: [
    { id: 'q-age', position: 0, type: 'number', unit: 'years', max_value: 100, config: {} },
    { id: 'q-injury', position: 2, type: 'long_text', unit: null, max_value: null, config: {} },
    { id: 'q-weight', position: 1, type: 'number', unit: 'lb', max_value: 1100, config: {} },
  ],
  // The answers come back in any order; the coach sees them in the order of the questions.
  form_answers: [
    { submission_id: 'sub-1', question_id: 'q-injury', question_label: 'Do you have any injuries? Tell us where and what happened.', value_number: null, value_text: 'Left knee,\nsurgery in 2024', value_json: null },
    { submission_id: 'sub-1', question_id: 'q-weight', question_label: 'What is your current weight?', value_number: 150, value_text: null, value_json: null },
    { submission_id: 'sub-1', question_id: 'q-age', question_label: 'How old are you?', value_number: 30, value_text: null, value_json: null },
  ],
  accounts: { weight_unit: 'lb' },
});

describe('welcome answers for the coach', () => {
  it('keeps each question apart from its answer, in the order of the questions', async () => {
    const [submission] = await loadFormSubmissionLines(supabase as never, 'form-1', { limit: 1, clientId: 'client-1' });
    expect(submission.answers).toEqual([
      { questionId: 'q-age', question: 'How old are you?', answer: '30 years' },
      { questionId: 'q-weight', question: 'What is your current weight?', answer: '150 lb' },
      { questionId: 'q-injury', question: 'Do you have any injuries? Tell us where and what happened.', answer: 'Left knee,\nsurgery in 2024' },
    ]);
    // The short lines of the check-in summaries stay as they were.
    expect(submission.lines[0]).toBe('How old are you?: 30 years');
  });

  it('shows each question and its answer as their own lines', () => {
    const html = renderToStaticMarkup(
      createElement(AnswerList, {
        answers: [
          { questionId: 'q-age', question: 'How old are you?', answer: '30 years' },
          { questionId: 'q-gym', question: 'Which gym do you usually go to?', answer: 'Gold gym' },
        ],
      }),
    );
    expect(html).toContain('<dt class="text-sm font-medium text-neutral-600">How old are you?</dt>');
    expect(html).toContain('>30 years</dd>');
    expect(html).not.toContain('?:');
  });
});
