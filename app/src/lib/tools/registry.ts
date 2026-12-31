import { EXCLUDED_DOMAINS, ToolRefusal, type ToolContext, type ToolDef, type ToolOutcome } from './types';

// The registry: the one place a tool is looked up and run. It checks, in order: the tool exists, the caller's role, the
// feature switch, the input, and the confirmation rule for send and destructive tools. Only then does the tool run.
// A tool that throws gives a fixed message, never its error text, which could carry a value from the data.

export type AnyTool = ToolDef<unknown, unknown>;

export type Registry = {
  tools: readonly AnyTool[];
  get(name: string): AnyTool | undefined;
  // The tools a caller may see: its role, and the feature switches that are on.
  visibleTo(ctx: Pick<ToolContext, 'role' | 'features'>): AnyTool[];
  run(name: string, ctx: ToolContext, args: unknown): Promise<ToolOutcome<unknown>>;
};

// The problems with a set of tools, as text. An empty list means the set is sound.
export function registryProblems(tools: readonly AnyTool[]): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const tool of tools) {
    if (seen.has(tool.name)) problems.push(`${tool.name}: the name is used twice.`);
    seen.add(tool.name);
    if (!/^[a-z]+(_[a-z]+)*$/.test(tool.name)) problems.push(`${tool.name}: the name must be snake_case with verb first.`);
    if (tool.description.trim().length < 40) problems.push(`${tool.name}: the description is too short for an AI reader.`);
    if (EXCLUDED_DOMAINS.includes(tool.domain)) problems.push(`${tool.name}: the ${tool.domain} domain is out of scope.`);
    if (tool.roles.length === 0) problems.push(`${tool.name}: no role may run it.`);
    if ((tool.effect === 'send' || tool.effect === 'destructive') && !tool.input.jsonSchema().properties) {
      problems.push(`${tool.name}: a ${tool.effect} tool needs an object input.`);
    }
    if (tool.effect === 'send' || tool.effect === 'destructive') {
      const properties = (tool.input.jsonSchema().properties ?? {}) as Record<string, unknown>;
      if (!('confirm' in properties)) problems.push(`${tool.name}: a ${tool.effect} tool must take a confirm field.`);
    }
  }
  return problems;
}

export function createRegistry(tools: readonly AnyTool[]): Registry {
  const problems = registryProblems(tools);
  if (problems.length > 0) throw new Error(`Tool registry: ${problems[0]}`);
  const byName = new Map(tools.map((tool) => [tool.name, tool] as const));

  return {
    tools,
    get: (name) => byName.get(name),

    visibleTo(ctx) {
      return tools.filter((tool) => tool.roles.includes(ctx.role) && (!tool.feature || ctx.features.includes(tool.feature)));
    },

    async run(name, ctx, args) {
      const tool = byName.get(name);
      if (!tool) return { ok: false, code: 'unknown_tool', message: 'That tool does not exist.' };
      if (!tool.roles.includes(ctx.role)) return { ok: false, code: 'forbidden', message: 'Your role cannot use this.' };
      if (tool.feature && !ctx.features.includes(tool.feature)) {
        return { ok: false, code: 'feature_off', message: 'This feature is not switched on for this account.' };
      }
      const parsed = tool.input.parse(args ?? {});
      if (!parsed.ok) return { ok: false, code: 'invalid_input', message: parsed.message };
      const input = parsed.value as Record<string, unknown>;
      if ((tool.effect === 'send' || tool.effect === 'destructive') && input.confirm !== true) {
        return { ok: false, code: 'confirmation_required', message: 'Confirm this action first (confirm: true).' };
      }

      let value: unknown;
      try {
        value = await tool.run(ctx, parsed.value);
      } catch (error) {
        if (error instanceof ToolRefusal) return { ok: false, code: error.code, message: error.message };
        return { ok: false, code: 'failed', message: 'The tool stopped unexpectedly. Nothing else was done.' };
      }
      if (tool.effect !== 'read') {
        try {
          await ctx.audit(tool.name, tool.subjectOf?.(parsed.value) ?? null);
        } catch {
          return { ok: false, code: 'failed', message: 'The change could not be recorded, so it was not reported as done.' };
        }
      }
      return { ok: true, value };
    },
  };
}
