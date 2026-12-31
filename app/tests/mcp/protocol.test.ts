import { describe, expect, it } from 'vitest';
import { handleMessage, serveLines, SUPPORTED_PROTOCOL_VERSIONS, type ToolDefinition } from '../../mcp/protocol';

const INFO = { name: 'coaching-platform', version: 'test' };

const tools: ToolDefinition[] = [
  {
    name: 'echo',
    description: 'Echoes the text argument.',
    inputSchema: { type: 'object', properties: { text: { type: 'string' } } },
    run: async (args) => ({ text: String(args.text ?? ''), isError: false }),
  },
  {
    name: 'boom',
    description: 'Always throws.',
    inputSchema: { type: 'object', properties: {} },
    run: async () => {
      throw new Error('secret value from a file');
    },
  },
];

describe('initialize and the basic methods', () => {
  it('answers the version the client asked for when this server knows it', async () => {
    const reply = await handleMessage(
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } },
      tools,
      INFO,
    );
    expect(reply).toMatchObject({ id: 1, result: { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: INFO } });
  });

  it('answers the newest version when the client asks for one this server does not know', async () => {
    const reply = await handleMessage({ jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '1999-01-01' } }, tools, INFO);
    expect(reply).toMatchObject({ result: { protocolVersion: SUPPORTED_PROTOCOL_VERSIONS[0] } });
  });

  it('answers ping with an empty result', async () => {
    expect(await handleMessage({ jsonrpc: '2.0', id: 3, method: 'ping' }, tools, INFO)).toEqual({ jsonrpc: '2.0', id: 3, result: {} });
  });

  it('lists each tool with its name, description and input schema', async () => {
    const reply = await handleMessage({ jsonrpc: '2.0', id: 4, method: 'tools/list' }, tools, INFO);
    expect(reply).toEqual({
      jsonrpc: '2.0',
      id: 4,
      result: {
        tools: [
          { name: 'echo', description: 'Echoes the text argument.', inputSchema: tools[0].inputSchema },
          { name: 'boom', description: 'Always throws.', inputSchema: tools[1].inputSchema },
        ],
      },
    });
  });
});

describe('tools/call', () => {
  it('runs the tool with its arguments and returns the text', async () => {
    const reply = await handleMessage(
      { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'echo', arguments: { text: 'hello' } } },
      tools,
      INFO,
    );
    expect(reply).toEqual({ jsonrpc: '2.0', id: 5, result: { content: [{ type: 'text', text: 'hello' }], isError: false } });
  });

  it('treats missing arguments as an empty object', async () => {
    const reply = await handleMessage({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'echo' } }, tools, INFO);
    expect(reply).toMatchObject({ result: { content: [{ type: 'text', text: '' }], isError: false } });
  });

  it('refuses an unknown tool, a missing name and arguments that are not an object', async () => {
    expect(await handleMessage({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'nope' } }, tools, INFO)).toMatchObject({
      error: { code: -32602 },
    });
    expect(await handleMessage({ jsonrpc: '2.0', id: 8, method: 'tools/call', params: {} }, tools, INFO)).toMatchObject({
      error: { code: -32602 },
    });
    expect(
      await handleMessage({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'echo', arguments: ['x'] } }, tools, INFO),
    ).toMatchObject({ error: { code: -32602 } });
  });

  it('turns a thrown error into a plain tool error, without the error text', async () => {
    const reply = await handleMessage({ jsonrpc: '2.0', id: 10, method: 'tools/call', params: { name: 'boom' } }, tools, INFO);
    expect(reply).toEqual({
      jsonrpc: '2.0',
      id: 10,
      result: { content: [{ type: 'text', text: 'The tool stopped unexpectedly. Nothing else was done.' }], isError: true },
    });
    expect(JSON.stringify(reply)).not.toContain('secret value');
  });
});

describe('notifications and bad requests', () => {
  it('gives no reply to a notification', async () => {
    expect(await handleMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }, tools, INFO)).toBeNull();
    expect(await handleMessage({ jsonrpc: '2.0', method: 'notifications/cancelled', params: {} }, tools, INFO)).toBeNull();
  });

  it('answers an unknown method with an id, and says nothing to an unknown notification', async () => {
    expect(await handleMessage({ jsonrpc: '2.0', id: 11, method: 'resources/list' }, tools, INFO)).toMatchObject({
      id: 11,
      error: { code: -32601 },
    });
    expect(await handleMessage({ jsonrpc: '2.0', method: 'resources/list' }, tools, INFO)).toBeNull();
  });

  it('rejects a message that is not an object, and one without a method', async () => {
    expect(await handleMessage([1, 2], tools, INFO)).toMatchObject({ id: null, error: { code: -32600 } });
    expect(await handleMessage({ jsonrpc: '2.0', id: 12 }, tools, INFO)).toMatchObject({ id: 12, error: { code: -32600 } });
  });
});

describe('serveLines', () => {
  it('answers each line in order, skips blank lines, and reports a line that is not JSON', async () => {
    const written: string[] = [];
    const lines = [
      '{"jsonrpc":"2.0","id":1,"method":"ping"}',
      '',
      'not json',
      '{"jsonrpc":"2.0","method":"notifications/initialized"}',
      '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"echo","arguments":{"text":"two"}}}',
    ];
    await serveLines((async function* () {
      yield* lines;
    })(), (line) => written.push(line), tools, INFO);

    expect(written.map((line) => JSON.parse(line))).toEqual([
      { jsonrpc: '2.0', id: 1, result: {} },
      { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error.' } },
      { jsonrpc: '2.0', id: 2, result: { content: [{ type: 'text', text: 'two' }], isError: false } },
    ]);
  });
});
