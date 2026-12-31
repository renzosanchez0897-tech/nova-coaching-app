import { describe, expect, it } from 'vitest';
import { loadPendingIntake } from '@/lib/client-intake';

// The welcome questions are checked before every page of the client app. Once they are sent, the answer must come from
// the first round of reads, without loading the form and its questions again.

type Rows = Record<string, { data: unknown; error: unknown }>;

function fakeSupabase(formId: string | null, rows: Rows) {
  const reads: string[] = [];
  const chain = (key: string) => {
    const result = rows[key] ?? { data: null, error: null };
    const self = {
      select: (columns: string) => chain(columns.includes('forms!inner') ? `${key}:sent-check` : key),
      eq: () => self,
      order: async () => result,
      limit: async () => result,
      maybeSingle: async () => result,
    };
    return self;
  };
  return {
    reads,
    client: {
      rpc: async () => {
        reads.push('rpc');
        return { data: formId, error: null };
      },
      from: (table: string) => {
        reads.push(table);
        return chain(table);
      },
    },
  };
}

describe('loadPendingIntake', () => {
  it('stops after one round when the welcome questions were already sent', async () => {
    const fake = fakeSupabase('form-1', { 'form_submissions:sent-check': { data: [{ id: 's-1' }], error: null } });
    expect(await loadPendingIntake(fake.client as never)).toBeNull();
    expect(fake.reads).toEqual(['rpc', 'form_submissions']);
  });

  it('shows the questions in their order while they are not sent', async () => {
    const fake = fakeSupabase('form-1', {
      'form_submissions:sent-check': { data: [], error: null },
      forms: { data: { id: 'form-1', title: 'Welcome questions', description: null }, error: null },
      form_submissions: { data: [], error: null },
      form_questions: {
        data: [
          { id: 'q0', type: 'number', label: 'How old are you?', required: true, options: [], unit: 'years', min_value: 10, max_value: 100, config: {} },
          { id: 'q1', type: 'short_text', label: 'Which gym do you usually go to?', required: true, options: [], unit: null, min_value: null, max_value: null, config: {} },
        ],
        error: null,
      },
    });
    const form = await loadPendingIntake(fake.client as never);
    expect(form?.questions.map((question) => question.label)).toEqual(['How old are you?', 'Which gym do you usually go to?']);
  });

  it('falls back to the full check when the quick read fails', async () => {
    const fake = fakeSupabase('form-1', {
      'form_submissions:sent-check': { data: null, error: { message: 'relationship not found' } },
      forms: { data: { id: 'form-1', title: 'Welcome questions', description: null }, error: null },
      form_submissions: { data: [{ id: 's-1' }], error: null },
      form_questions: { data: [], error: null },
    });
    expect(await loadPendingIntake(fake.client as never)).toBeNull();
  });

  it('is nothing for an account without welcome questions', async () => {
    const fake = fakeSupabase(null, {});
    expect(await loadPendingIntake(fake.client as never)).toBeNull();
  });
});
