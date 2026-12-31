import { isIsoDate } from '@/lib/dates';
import { isUuid } from '@/lib/input';

// One small schema language for tool inputs. It checks the input at run time and produces the JSON Schema that AI
// clients and MCP read. Objects reject keys they do not know, so a tool call cannot slip in an extra field.

export type Parsed<T> = { ok: true; value: T } | { ok: false; message: string };

export type Schema<T> = {
  readonly required: boolean;
  parse(value: unknown): Parsed<T>;
  jsonSchema(): Record<string, unknown>;
};

type Options = { description?: string };

function field<T>(
  check: (value: unknown) => Parsed<T>,
  json: (options: Options) => Record<string, unknown>,
  options: Options,
  required = true,
): Schema<T> {
  return {
    required,
    parse(value) {
      return check(value);
    },
    jsonSchema() {
      return json(options);
    },
  };
}

export const schema = {
  string(limits: { min?: number; max?: number; pattern?: RegExp; description?: string } = {}): Schema<string> {
    const min = limits.min ?? 1;
    const max = limits.max ?? 200;
    return field(
      (value) => {
        if (typeof value !== 'string') return { ok: false, message: 'Must be text.' };
        const text = value.trim();
        if (text.length < min || text.length > max) return { ok: false, message: `Must be between ${min} and ${max} characters.` };
        if (limits.pattern && !limits.pattern.test(text)) return { ok: false, message: 'Has characters that are not allowed.' };
        return { ok: true, value: text };
      },
      (options) => ({
        type: 'string',
        minLength: min,
        maxLength: max,
        ...(options.description ? { description: options.description } : {}),
      }),
      { description: limits.description },
    );
  },

  uuid(options: Options = {}): Schema<string> {
    return field(
      (value) => {
        if (typeof value !== 'string' || !isUuid(value.trim())) return { ok: false, message: 'Must be an id (a UUID).' };
        return { ok: true, value: value.trim() };
      },
      (opts) => ({ type: 'string', format: 'uuid', ...(opts.description ? { description: opts.description } : {}) }),
      options,
    );
  },

  boolean(options: Options = {}): Schema<boolean> {
    return field(
      (value) => (typeof value === 'boolean' ? { ok: true, value } : { ok: false, message: 'Must be true or false.' }),
      (opts) => ({ type: 'boolean', ...(opts.description ? { description: opts.description } : {}) }),
      options,
    );
  },

  integer(limits: { min: number; max: number } & Options): Schema<number> {
    return field(
      (value) => {
        if (typeof value !== 'number' || !Number.isInteger(value)) return { ok: false, message: 'Must be a whole number.' };
        if (value < limits.min || value > limits.max) return { ok: false, message: `Must be between ${limits.min} and ${limits.max}.` };
        return { ok: true, value };
      },
      (opts) => ({
        type: 'integer',
        minimum: limits.min,
        maximum: limits.max,
        ...(opts.description ? { description: opts.description } : {}),
      }),
      limits,
    );
  },

  enumOf<T extends string>(values: readonly T[], options: Options = {}): Schema<T> {
    return field(
      (value) =>
        typeof value === 'string' && (values as readonly string[]).includes(value)
          ? { ok: true, value: value as T }
          : { ok: false, message: `Must be one of: ${values.join(', ')}.` },
      (opts) => ({ type: 'string', enum: [...values], ...(opts.description ? { description: opts.description } : {}) }),
      options,
    );
  },

  optional<T>(inner: Schema<T>): Schema<T | undefined> {
    return {
      required: false,
      parse(value) {
        if (value === undefined) return { ok: true, value: undefined };
        return inner.parse(value);
      },
      jsonSchema() {
        return inner.jsonSchema();
      },
    };
  },

  // A date as YYYY-MM-DD.
  isoDate(options: Options = {}): Schema<string> {
    return field(
      (value) => (typeof value === 'string' && isIsoDate(value) ? { ok: true, value } : { ok: false, message: 'Must be a date as YYYY-MM-DD.' }),
      (opts) => ({ type: 'string', format: 'date', ...(opts.description ? { description: opts.description } : {}) }),
      options,
    );
  },

  // A list of up to `max` items, each one checked by `item`.
  list<T>(item: Schema<T>, limits: { max: number } & Options): Schema<T[]> {
    return field(
      (value) => {
        if (!Array.isArray(value)) return { ok: false, message: 'Must be a list.' };
        if (value.length > limits.max) return { ok: false, message: `Must have at most ${limits.max} items.` };
        const out: T[] = [];
        for (const entry of value) {
          const parsed = item.parse(entry);
          if (!parsed.ok) return { ok: false, message: parsed.message };
          out.push(parsed.value);
        }
        return { ok: true, value: out };
      },
      (opts) => ({
        type: 'array',
        items: item.jsonSchema(),
        maxItems: limits.max,
        ...(opts.description ? { description: opts.description } : {}),
      }),
      limits,
    );
  },

  // The value, or null. A field the coach can clear takes null.
  nullable<T>(inner: Schema<T>): Schema<T | null> {
    return {
      required: false,
      parse(value) {
        if (value === null) return { ok: true, value: null };
        return inner.parse(value);
      },
      jsonSchema() {
        return { anyOf: [inner.jsonSchema(), { type: 'null' }] };
      },
    };
  },

  // The object's fields. Unknown keys are refused.
  object<T extends Record<string, unknown>>(shape: { [K in keyof T]-?: Schema<T[K]> }, options: Options = {}): Schema<T> {
    const keys = Object.keys(shape) as Array<keyof T & string>;
    return {
      required: true,
      parse(value) {
        if (typeof value !== 'object' || value === null || Array.isArray(value)) return { ok: false, message: 'Must be an object.' };
        const input = value as Record<string, unknown>;
        const unknown = Object.keys(input).filter((key) => !keys.includes(key as keyof T & string));
        if (unknown.length > 0) return { ok: false, message: `Unknown field: ${unknown[0].slice(0, 40)}.` };
        const out: Record<string, unknown> = {};
        for (const key of keys) {
          const field = shape[key];
          const parsed = field.parse(input[key]);
          if (!parsed.ok) {
            if (input[key] === undefined && !field.required) continue;
            return { ok: false, message: `${key}: ${parsed.message}` };
          }
          if (parsed.value !== undefined) out[key] = parsed.value;
        }
        return { ok: true, value: out as T };
      },
      jsonSchema() {
        const properties: Record<string, unknown> = {};
        const required: string[] = [];
        for (const key of keys) {
          properties[key] = shape[key].jsonSchema();
          if (shape[key].required) required.push(key);
        }
        return {
          type: 'object',
          properties,
          required,
          additionalProperties: false,
          ...(options.description ? { description: options.description } : {}),
        };
      },
    };
  },
};
