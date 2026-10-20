// =============================================================================
// MIMO 2.7 REST API — External MCP Server Routes
// =============================================================================
//
// Manage connections to third-party Model Context Protocol servers (stdio or
// streamable HTTP). Discovered tools are namespaced `<serverId>__<tool>` and
// registered on the shared MCPServer so they also appear under /api/v1/mcp/tools.
//
//   GET    /api/v1/mcp/servers             — list configured servers + status
//   POST   /api/v1/mcp/servers             — add/connect a server
//   DELETE /api/v1/mcp/servers/:id         — disconnect + remove
//   POST   /api/v1/mcp/servers/:id/reconnect
//   GET    /api/v1/mcp/servers/:id/tools   — list that server's tools
//   POST   /api/v1/mcp/servers/:id/call    — call a tool on that server
// =============================================================================

import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { getApiContext } from '../lib/state.js';
import type { ApiResponse } from '../types/api.js';

interface AddServerBody {
  id: string;
  name?: string;
  transport: 'stdio' | 'http';
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  cwd?: string;
  shell?: boolean;
  url?: string;
  headers?: Record<string, string>;
  enabled?: boolean;
  timeoutMs?: number;
}

export function registerMcpServerRoutes(app: FastifyInstance): void {

  // ── GET /api/v1/mcp/servers ─────────────────────────────────────────────
  app.get('/api/v1/mcp/servers', {
    schema: { tags: ['MCP'], summary: 'List configured external MCP servers' },
  }, async (request, reply) => {
    const ctx = getApiContext();
    const servers = ctx.externalMcp.listServers();
    return reply.send({
      success: true,
      data: { servers, total: servers.length },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.2.0' },
    } as ApiResponse);
  });

  // ── POST /api/v1/mcp/servers ────────────────────────────────────────────
  app.post('/api/v1/mcp/servers', {
    schema: {
      tags: ['MCP'],
      summary: 'Add and connect an external MCP server',
      body: {
        type: 'object',
        required: ['id', 'transport'],
        properties: {
          id: { type: 'string', description: 'Unique id (used as tool namespace)' },
          name: { type: 'string' },
          transport: { type: 'string', enum: ['stdio', 'http'] },
          command: { type: 'string', description: 'stdio: executable, e.g. "python" or "npx"' },
          args: { type: 'array', items: { type: 'string' } },
          env: { type: 'object' },
          cwd: { type: 'string' },
          url: { type: 'string', description: 'http: MCP endpoint URL' },
          headers: { type: 'object' },
          enabled: { type: 'boolean' },
        },
      },
    },
  }, async (request: FastifyRequest<{ Body: AddServerBody }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const body = request.body;
    if (!body?.id || !body?.transport) {
      return reply.status(400).send({
        success: false,
        error: { code: 'INVALID_INPUT', message: 'Both "id" and "transport" are required' },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.2.0' },
      } as ApiResponse);
    }
    if (body.transport === 'stdio' && !body.command) {
      return reply.status(400).send({
        success: false,
        error: { code: 'INVALID_INPUT', message: 'stdio transport requires a "command"' },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.2.0' },
      } as ApiResponse);
    }
    if (body.transport === 'http' && !body.url) {
      return reply.status(400).send({
        success: false,
        error: { code: 'INVALID_INPUT', message: 'http transport requires a "url"' },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.2.0' },
      } as ApiResponse);
    }

    const info = await ctx.externalMcp.addServer(body);
    return reply.status(201).send({
      success: true,
      data: info,
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.2.0' },
    } as ApiResponse);
  });

  // ── DELETE /api/v1/mcp/servers/:id ──────────────────────────────────────
  app.delete('/api/v1/mcp/servers/:id', {
    schema: { tags: ['MCP'], summary: 'Disconnect and remove an external MCP server' },
  }, async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const removed = await ctx.externalMcp.removeServer(request.params.id);
    return reply.status(removed ? 200 : 404).send({
      success: removed,
      data: { removed, id: request.params.id },
      error: removed ? undefined : { code: 'SERVER_NOT_FOUND', message: `Server not found: ${request.params.id}` },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.2.0' },
    } as ApiResponse);
  });

  // ── POST /api/v1/mcp/servers/:id/reconnect ──────────────────────────────
  app.post('/api/v1/mcp/servers/:id/reconnect', {
    schema: { tags: ['MCP'], summary: 'Reconnect an external MCP server' },
  }, async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    try {
      const info = await ctx.externalMcp.reconnect(request.params.id);
      return reply.send({
        success: true,
        data: info,
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.2.0' },
      } as ApiResponse);
    } catch (err: unknown) {
      return reply.status(404).send({
        success: false,
        error: { code: 'RECONNECT_FAILED', message: err instanceof Error ? err.message : 'Reconnect failed' },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.2.0' },
      } as ApiResponse);
    }
  });

  // ── GET /api/v1/mcp/servers/:id/tools ───────────────────────────────────
  app.get('/api/v1/mcp/servers/:id/tools', {
    schema: { tags: ['MCP'], summary: "List an external MCP server's tools" },
  }, async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const tools = ctx.externalMcp.getTools(request.params.id);
    return reply.send({
      success: true,
      data: { server: request.params.id, tools, total: tools.length },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.2.0' },
    } as ApiResponse);
  });

  // ── POST /api/v1/mcp/servers/:id/call ───────────────────────────────────
  app.post('/api/v1/mcp/servers/:id/call', {
    schema: { tags: ['MCP'], summary: 'Call a tool on an external MCP server' },
  }, async (request: FastifyRequest<{ Params: { id: string }; Body: { tool: string; args?: Record<string, unknown> } }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const { tool, args } = request.body || {};
    if (!tool) {
      return reply.status(400).send({
        success: false,
        error: { code: 'INVALID_INPUT', message: '"tool" is required' },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.2.0' },
      } as ApiResponse);
    }
    try {
      const result = await ctx.externalMcp.callTool(request.params.id, tool, args ?? {});
      return reply.send({
        success: true,
        data: { server: request.params.id, tool, result },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.2.0' },
      } as ApiResponse);
    } catch (err: unknown) {
      return reply.status(500).send({
        success: false,
        error: { code: 'MCP_CALL_FAILED', message: err instanceof Error ? err.message : 'Tool call failed' },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.2.0' },
      } as ApiResponse);
    }
  });
}
