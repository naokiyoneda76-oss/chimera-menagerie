// Minimal dependency-free MCP server over stdio (newline-delimited JSON-RPC 2.0).
// Supports initialize, notifications/initialized, ping, tools/list, tools/call.
import { createInterface } from 'node:readline';

export interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, { type: string; description: string }>;
    required: string[];
    additionalProperties: false;
  };
  handler: (args: Record<string, unknown>) => Promise<unknown>;
}

// A tool failure that carries structured details (for example failed city IDs).
export class ToolFailure extends Error {
  details: Record<string, unknown>;
  constructor(message: string, details: Record<string, unknown> = {}) {
    super(message);
    this.details = details;
  }
}

const PROTOCOL_VERSION = '2024-11-05';

interface RpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: any;
}

function validateArgs(tool: ToolDefinition, args: unknown): Record<string, unknown> {
  if (args === undefined || args === null) args = {};
  if (typeof args !== 'object' || Array.isArray(args)) throw new ToolFailure('arguments must be an object');
  const record = args as Record<string, unknown>;
  for (const key of tool.inputSchema.required) {
    if (typeof record[key] !== 'string' || record[key] === '') {
      throw new ToolFailure(`argument ${key} is required and must be a non-empty string`);
    }
  }
  return record;
}

export async function handleRequest(
  serverName: string,
  tools: ToolDefinition[],
  request: RpcRequest,
): Promise<Record<string, unknown> | null> {
  const id = request.id;
  const isNotification = id === undefined;
  const ok = (result: unknown) => ({ jsonrpc: '2.0', id, result });
  const fail = (code: number, message: string) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });

  switch (request.method) {
    case 'initialize':
      return ok({
        protocolVersion: PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: { name: serverName, version: '1.0.0' },
      });
    case 'ping':
      return isNotification ? null : ok({});
    case 'tools/list':
      return ok({
        tools: tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })),
      });
    case 'tools/call': {
      const tool = tools.find((t) => t.name === request.params?.name);
      if (!tool) return fail(-32602, `Unknown tool: ${String(request.params?.name)}`);
      try {
        const args = validateArgs(tool, request.params?.arguments);
        const result = await tool.handler(args);
        return ok({ content: [{ type: 'text', text: JSON.stringify(result) }] });
      } catch (e) {
        const payload: Record<string, unknown> = {
          error: e instanceof Error ? e.message : String(e),
          ...(e instanceof ToolFailure ? e.details : {}),
        };
        return ok({ content: [{ type: 'text', text: JSON.stringify(payload) }], isError: true });
      }
    }
    default:
      if (isNotification) return null; // notifications/initialized and other notifications
      return fail(-32601, `Method not found: ${String(request.method)}`);
  }
}

export function runStdioServer(serverName: string, tools: ToolDefinition[]): void {
  const rl = createInterface({ input: process.stdin });
  const pending = new Set<Promise<void>>();
  rl.on('line', (line) => {
    if (line.trim() === '') return;
    const work = (async () => {
      let request: RpcRequest;
      try {
        request = JSON.parse(line);
      } catch {
        process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }) + '\n');
        return;
      }
      const response = await handleRequest(serverName, tools, request);
      if (response) process.stdout.write(JSON.stringify(response) + '\n');
    })();
    pending.add(work);
    void work.finally(() => pending.delete(work));
  });
  // Finish in-flight calls before exiting when stdin closes.
  rl.on('close', () => {
    void Promise.allSettled([...pending]).then(() => process.exit(0));
  });
}
