// =============================================================================
// Optimus 3.0 REST API — Local Agent Tools
// =============================================================================
//
//   GET  /api/v1/tools        — list the sandboxed local tools
//   POST /api/v1/tools/call   — invoke a tool by name
//
// The same tools are also exposed over MCP (/api/v1/mcp/tools,
// /api/v1/mcp/call) and any connected external MCP servers.
// =============================================================================

import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { getApiContext } from '../lib/state.js';
import type { ApiResponse } from '../types/api.js';

export function registerToolRoutes(app: FastifyInstance): void {

  app.get('/api/v1/tools', {
    schema: { tags: ['Tools'], summary: 'List sandboxed local agent tools' },
  }, async (request, reply) => {
    const ctx = getApiContext();
    return reply.send({
      success: true,
      data: {
        tools: ctx.localTools.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema })),
        total: ctx.localTools.length,
      },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
    } as ApiResponse);
  });

  app.post('/api/v1/tools/call', {
    schema: {
      tags: ['Tools'],
      summary: 'Invoke a local agent tool by name',
      body: {
        type: 'object',
        required: ['tool'],
        properties: {
          tool: { type: 'string', description: 'Tool name (e.g. read_file, list_dir, fetch_url)' },
          args: { type: 'object', description: 'Tool arguments' },
        },
      },
    },
  }, async (request: FastifyRequest<{ Body: { tool: string; args?: Record<string, unknown> } }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const { tool, args } = request.body || {};
    if (!tool) {
      return reply.status(400).send({
        success: false,
        error: { code: 'INVALID_INPUT', message: '"tool" is required' },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
      } as ApiResponse);
    }
    try {
      const result = await ctx.mcpServer.callTool(tool, args ?? {});
      return reply.send({
        success: true,
        data: { tool, result },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
      } as ApiResponse);
    } catch (err: unknown) {
      return reply.status(500).send({
        success: false,
        error: { code: 'TOOL_CALL_FAILED', message: err instanceof Error ? err.message : 'Tool call failed', details: { tool } },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
      } as ApiResponse);
    }
  });
}
