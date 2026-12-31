import { describe, expect, it } from 'vitest';
import { schema } from '@/lib/tools/schema';

describe('the input schema', () => {
  it('accepts a well-formed object and trims its text', () => {
    const input = schema.object<{ name: string; count: number }>({
      name: schema.string({ min: 2, max: 10 }),
      count: schema.integer({ min: 0, max: 5 }),
    });
    expect(input.parse({ name: '  Jo  ', count: 3 })).toEqual({ ok: true, value: { name: 'Jo', count: 3 } });
  });

  it('refuses an unknown field, so a tool call cannot slip an extra value in', () => {
    const input = schema.object<{ id: string }>({ id: schema.uuid() });
    const result = input.parse({ id: '11111111-1111-4111-8111-111111111111', extra: true });
    expect(result).toEqual({ ok: false, message: 'Unknown field: extra.' });
  });

  it('refuses a missing required field and an out-of-range number', () => {
    const input = schema.object<{ n: number }>({ n: schema.integer({ min: 1, max: 3 }) });
    expect(input.parse({})).toMatchObject({ ok: false });
    expect(input.parse({ n: 4 })).toEqual({ ok: false, message: 'n: Must be between 1 and 3.' });
  });

  it('leaves an optional field out and keeps it out of the result', () => {
    const input = schema.object<{ note?: string }>({ note: schema.optional(schema.string()) });
    expect(input.parse({})).toEqual({ ok: true, value: {} });
  });

  it('refuses a value of the wrong type, including a boolean given as text', () => {
    const input = schema.object<{ ok: boolean }>({ ok: schema.boolean() });
    expect(input.parse({ ok: 'yes' })).toMatchObject({ ok: false });
    expect(input.parse({ ok: true })).toEqual({ ok: true, value: { ok: true } });
  });

  it('refuses an id that is not a UUID', () => {
    expect(schema.uuid().parse('not-an-id')).toMatchObject({ ok: false });
  });

  it('refuses a value outside an enumeration', () => {
    const input = schema.enumOf(['a', 'b'] as const);
    expect(input.parse('c')).toMatchObject({ ok: false });
    expect(input.parse('b')).toEqual({ ok: true, value: 'b' });
  });

  it('produces the JSON Schema an AI client reads, with unknown fields refused', () => {
    const json = schema
      .object<{ id: string; note?: string }>({
        id: schema.uuid({ description: 'A client id.' }),
        note: schema.optional(schema.string({ max: 50 })),
      })
      .jsonSchema();
    expect(json).toEqual({
      type: 'object',
      properties: {
        id: { type: 'string', format: 'uuid', description: 'A client id.' },
        note: { type: 'string', minLength: 1, maxLength: 50 },
      },
      required: ['id'],
      additionalProperties: false,
    });
  });
});
