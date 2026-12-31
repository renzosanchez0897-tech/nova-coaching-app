import { describe, expect, it } from 'vitest';
import { ImportReadError } from '@/lib/import/db-errors';
import { supabaseImportReader, type SupabaseServerClient } from '@/lib/import/supabase';

// A stand-in for the coach's Supabase session: every table read returns the same error.
function failingClient(error: { code: string; message: string }): SupabaseServerClient {
  const result = { data: null, error };
  const chain = {
    select: () => chain,
    eq: () => chain,
    or: () => chain,
    then: (resolve: (value: typeof result) => unknown) => resolve(result),
  };
  return { from: () => chain } as unknown as SupabaseServerClient;
}

describe('supabaseImportReader read failures', () => {
  it('names the food_aliases table when that read fails', async () => {
    const reader = supabaseImportReader(failingClient({ code: '42P01', message: 'relation "food_aliases" does not exist' }), 'account-id');
    const failure = await reader.foodAliases().catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(ImportReadError);
    expect((failure as ImportReadError).table).toBe('food_aliases');
    expect((failure as ImportReadError).code).toBe('42P01');
  });
});
