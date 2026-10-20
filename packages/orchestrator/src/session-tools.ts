/**
 * Session Tools — expose the append-only session log to agents and MCP clients.
 *
 * These are the *consumer* side of the session seam: the agent loop and the API
 * both talk to `SessionLog`, and this module renders it as MCP tools so the
 * model can search its own past conversations. The shape matches
 * `createRagMcpTools` so the same registration path works unchanged.
 */

import type { SessionLog } from './session-log.js';

export interface SessionMcpTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  handler: (args: Record<string, unknown>) => Promise<Record<string, unknown>>;
}

export function createSessionMcpTools(log: SessionLog): SessionMcpTool[] {
  return [
    {
      name: 'session_search',
      description:
        'Full-text search across past conversation events (messages, tool calls, plans). ' +
        'Use it to recall earlier decisions, findings, or file paths from previous sessions.',
      inputSchema: {
        type: 'object',
        required: ['query'],
        properties: {
          query: { type: 'string', description: 'Natural-language or keyword search query' },
          sessionId: { type: 'string', description: 'Restrict search to one session id' },
          limit: { type: 'number', description: 'Maximum hits to return (default 10)' },
        },
      },
      handler: async (args) => {
        const query = String(args.query ?? '');
        const limit = typeof args.limit === 'number' ? args.limit : 10;
        const sessionId = typeof args.sessionId === 'string' ? args.sessionId : undefined;
        const hits = await log.search(query, sessionId ? { limit, sessionId } : { limit });
        return { query, count: hits.length, results: hits };
      },
    },
    {
      name: 'session_list',
      description: 'List known conversation sessions, most recently updated first.',
      inputSchema: {
        type: 'object',
        properties: {
          limit: { type: 'number', description: 'Maximum sessions to return (default 20)' },
        },
      },
      handler: async (args) => {
        const limit = typeof args.limit === 'number' ? args.limit : 20;
        const sessions = await log.listSessions();
        return { count: sessions.length, sessions: sessions.slice(0, limit) };
      },
    },
    {
      name: 'session_get',
      description:
        'Read a session: its folded projection (title, todos, goals, plan, usage) ' +
        'and the most recent events.',
      inputSchema: {
        type: 'object',
        required: ['sessionId'],
        properties: {
          sessionId: { type: 'string', description: 'Session id' },
          eventLimit: { type: 'number', description: 'Number of recent events to include (default 50)' },
        },
      },
      handler: async (args) => {
        const sessionId = String(args.sessionId ?? '');
        const eventLimit = typeof args.eventLimit === 'number' ? args.eventLimit : 50;
        const [projection, events] = await Promise.all([
          log.project(sessionId),
          log.events(sessionId, { limit: eventLimit }),
        ]);
        if (!projection) return { sessionId, found: false };
        return { sessionId, found: true, projection, events };
      },
    },
  ];
}

/** Register the session tools onto anything with `registerTool`. */
export function registerSessionTools(
  target: { registerTool(tool: { name: string; description: string; inputSchema: Record<string, unknown>; handler: (args: Record<string, unknown>) => unknown }): void },
  log: SessionLog,
): number {
  const tools = createSessionMcpTools(log);
  for (const tool of tools) {
    target.registerTool({
      name: tool.name,
      description: tool.description,
      inputSchema: tool.inputSchema,
      handler: (args) => tool.handler(args),
    });
  }
  return tools.length;
}
