// The Model Context Protocol over stdio, written by hand: one JSON-RPC 2.0 message per line. A tools-only server needs
// four methods: initialize, ping, tools/list and tools/call. Notifications get no reply. Anything else that has an id
// gets "method not found". Stdout is the protocol, so nothing else may be written to it.

export const SUPPORTED_PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'] as const;

export type ToolResult = { text: string; isError: boolean };

export type ToolDefinition = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  run(args: Record<string, unknown>): Promise<ToolResult>;
};

export type ServerInfo = { name: string; version: string };

type Json = Record<string, unknown>;
type Id = string | number | null;

const PARSE_ERROR = -32700;
const INVALID_REQUEST = -32600;
const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);

function failure(id: Id, code: number, message: string): Json {
  return { jsonrpc: '2.0', id, error: { code, message } };
}

function success(id: Id, result: Json): Json {
  return { jsonrpc: '2.0', id, result };
}

// The client's version when this server knows it; otherwise the newest one this server speaks.
function negotiateVersion(params: unknown): string {
  const requested = isObject(params) ? params.protocolVersion : undefined;
  return (SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(requested as string)
    ? (requested as string)
    : SUPPORTED_PROTOCOL_VERSIONS[0];
}

async function callTool(id: Id, params: unknown, tools: ToolDefinition[]): Promise<Json> {
  if (!isObject(params) || typeof params.name !== 'string') return failure(id, INVALID_PARAMS, 'Give the tool name.');
  const tool = tools.find((candidate) => candidate.name === params.name);
  if (!tool) return failure(id, INVALID_PARAMS, 'Unknown tool.');
  const args = params.arguments ?? {};
  if (!isObject(args)) return failure(id, INVALID_PARAMS, 'Give the arguments as an object.');
  try {
    const outcome = await tool.run(args);
    return success(id, { content: [{ type: 'text', text: outcome.text }], isError: outcome.isError });
  } catch {
    // The error itself is not sent: it could carry a value from a file or the database.
    return success(id, { content: [{ type: 'text', text: 'The tool stopped unexpectedly. Nothing else was done.' }], isError: true });
  }
}

// The reply to one message, or null when there is none (a notification).
export async function handleMessage(message: unknown, tools: ToolDefinition[], info: ServerInfo): Promise<Json | null> {
  if (!isObject(message)) return failure(null, INVALID_REQUEST, 'Invalid request.');
  const isNotification = !('id' in message);
  const id = (message.id ?? null) as Id;
  if (typeof message.method !== 'string') return isNotification ? null : failure(id, INVALID_REQUEST, 'Invalid request.');
  const method = message.method;
  if (method.startsWith('notifications/')) return null;

  switch (method) {
    case 'initialize':
      return success(id, {
        protocolVersion: negotiateVersion(message.params),
        capabilities: { tools: {} },
        serverInfo: info,
      });
    case 'ping':
      return success(id, {});
    case 'tools/list':
      return success(id, {
        tools: tools.map((tool) => ({ name: tool.name, description: tool.description, inputSchema: tool.inputSchema })),
      });
    case 'tools/call':
      return callTool(id, message.params, tools);
    default:
      return isNotification ? null : failure(id, METHOD_NOT_FOUND, `Method not found: ${method.slice(0, 80)}`);
  }
}

// Reads lines, answers each message in order, and writes one line back for each reply.
export async function serveLines(
  lines: AsyncIterable<string>,
  write: (line: string) => void,
  tools: ToolDefinition[],
  info: ServerInfo,
): Promise<void> {
  for await (const line of lines) {
    if (line.trim() === '') continue;
    let message: unknown;
    try {
      message = JSON.parse(line);
    } catch {
      write(JSON.stringify(failure(null, PARSE_ERROR, 'Parse error.')));
      continue;
    }
    const reply = await handleMessage(message, tools, info);
    if (reply !== null) write(JSON.stringify(reply));
  }
}
