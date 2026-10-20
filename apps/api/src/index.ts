// =============================================================================
// OPTIMUS 3.0 REST API — Fastify Server Entry Point
// =============================================================================

// Side-effect import: loads .env into process.env before any module below reads
// it. Must stay first — ESM evaluates static imports in source order.
import './env.js';

import Fastify, { type FastifyInstance, type FastifyRequest, type FastifyReply } from 'fastify';
import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';

import { initializeApiContext, getApiContext, resetApiContext } from './lib/state.js';
import { parseCorsOrigin, parseWindowMs } from './lib/config.js';
import { createRedisRateLimitStoreClass } from '@optimus/orchestrator';
import { registerErrorHandler } from './plugins/error-handler.js';
import { registerAuthPlugin, configureAuth } from './plugins/auth.js';
import { registerAgentRoutes } from './routes/agents.js';
import { registerTaskRoutes } from './routes/tasks.js';
import { registerChatRoutes } from './routes/chat.js';
import { registerSwarmRoutes } from './routes/swarm.js';
import { registerMetricsRoutes } from './routes/metrics.js';
import { registerCostRoutes } from './routes/cost.js';
import { registerMemoryRoutes } from './routes/memory.js';
import { registerProviderRoutes } from './routes/providers.js';
import { registerTenantRoutes } from './routes/tenants.js';
import { registerSkillRoutes } from './routes/skills.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerIntegrationRoutes } from './routes/integrations.js';
import { registerAttachmentRoutes } from './routes/attachments.js';
import { registerMicrophoneRoutes } from './routes/microphone.js';
// MIMO 2.7: real uploads, RAG knowledge base, and external MCP servers
import { registerUploadRoutes } from './routes/uploads.js';
import { registerRagRoutes } from './routes/rag.js';
import { registerMcpServerRoutes } from './routes/mcp-servers.js';
import { registerToolRoutes } from './routes/tools.js';
import { registerAgentLoopRoutes } from './routes/agent.js';
import { registerAgentSkillRoutes } from './routes/agent-skills.js';
import { registerJobRoutes } from './routes/jobs.js';
import { registerInfraRoutes } from './routes/infra.js';
import { registerSessionRoutes } from './routes/sessions.js';
import { registerWorkflowRoutes } from './routes/workflows.js';
import { registerOpenClawBridge } from './plugins/openclaw-bridge.js';
import type { ApiResponse } from './types/api.js';
import { OPTIMUS_VERSION } from '@optimus/core';
import os from 'node:os';

// =============================================================================
// Server Configuration
// =============================================================================

export interface ServerConfig {
  port: number;
  host: string;
  requireAuth: boolean;
  masterApiKey?: string;
  rateLimitMax: number;
  rateLimitWindow: string;
  corsOrigin: string | string[] | boolean;
  /**
   * MCP WebSocket port for real-time agent event streaming.
   * Set to 0 to disable the MCP WebSocket transport.
   * Default: 3101
   */
  mcpWsPort: number;
}

const DEFAULT_CONFIG: ServerConfig = {
  port: parseInt(process.env.PORT || '3100', 10),
  host: process.env.HOST || '0.0.0.0',
  requireAuth: process.env.REQUIRE_AUTH === 'true',
  masterApiKey: process.env.MASTER_API_KEY,
  rateLimitMax: parseInt(process.env.RATE_LIMIT_MAX || '100', 10),
  rateLimitWindow: process.env.RATE_LIMIT_WINDOW || '1 minute',
  // Reflect the request origin by default so credentialed (cookie) requests
  // work. A literal `*` is rejected by browsers on a credentialed request, so
  // `CORS_ORIGIN=*` means "reflect any origin" rather than "send a wildcard".
  // Use a comma-separated allowlist in production.
  corsOrigin: parseCorsOrigin(process.env.CORS_ORIGIN),
  mcpWsPort: parseInt(process.env.MCP_WS_PORT || '3101', 10),
};

// =============================================================================
// Server Factory
// =============================================================================

export async function createServer(config?: Partial<ServerConfig>): Promise<FastifyInstance> {
  const cfg = { ...DEFAULT_CONFIG, ...config };

  // Set MCP WS port in env so lib/state.ts picks it up
  if (cfg.mcpWsPort) {
    process.env.MCP_WS_PORT = String(cfg.mcpWsPort);
  }

  // Initialize all orchestrator services (also starts MCP WebSocket transport)
  await initializeApiContext();

  // Create Fastify instance
  const app = Fastify({
    logger: {
      level: process.env.LOG_LEVEL || 'info',
      ...(process.env.NODE_ENV === 'development' ? { transport: { target: 'pino-pretty' as const, options: { colorize: true } } } : {}),
    },
  });

  // ===========================================================================
  // Plugins
  // ===========================================================================

  await app.register(cors, {
    origin: cfg.corsOrigin,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'x-api-key', 'x-tenant-id'],
    credentials: true,
  });

  // ===========================================================================
  // OpenAPI / Swagger Documentation
  // ===========================================================================

  await app.register(swagger, {
    openapi: {
      openapi: '3.1.0',
      info: {
        title: 'Optimus 3.0 API',
        description: 'Optimus 3.0 — next-generation multi-agent orchestration platform. REST API for agent management, task execution, swarm coordination, RAG knowledge retrieval, file uploads, external MCP servers, and system monitoring. Also exposes an MCP WebSocket at /ws/mcp for real-time agent streaming.',
        version: OPTIMUS_VERSION.full,
        contact: { name: 'MIMO Team', url: 'https://mimo.ai' },
      },
      servers: [
        { url: `http://localhost:${cfg.port}`, description: 'Local development' },
        { url: 'https://api.mimo.ai', description: 'Production' },
      ],
      tags: [
        { name: 'Health', description: 'System health and diagnostics' },
        { name: 'Agents', description: 'Agent lifecycle management' },
        { name: 'Tasks', description: 'Task orchestration and execution' },
        { name: 'Chat', description: 'Interactive chat with agent swarm' },
        { name: 'Swarm', description: 'Swarm topology and coordination' },
        { name: 'MCP', description: 'Model Context Protocol tool invocation' },
        { name: 'Metrics', description: 'Performance and usage metrics' },
        { name: 'Cost', description: 'Cost tracking and budgeting' },
        { name: 'Memory', description: 'Agent memory and retrieval' },
        { name: 'Providers', description: 'LLM provider configuration' },
        { name: 'Tenants', description: 'Multi-tenant management' },
        { name: 'Skills', description: 'Skill execution and management' },
        { name: 'Auth', description: 'Authentication and sessions' },
        { name: 'Attachments', description: 'Attachment download, scanning, and processing' },
        { name: 'Uploads', description: 'Multipart file upload, storage, and extraction' },
        { name: 'RAG', description: 'Retrieval-augmented generation knowledge base' },
        { name: 'Tools', description: 'Sandboxed local agent tools (fs, shell, fetch)' },
        { name: 'Agent', description: 'Autonomous agent loop, subagents, skills, and scheduled jobs' },
        { name: 'Infra', description: 'Cache statistics and distributed message bus' },
        { name: 'Microphone', description: 'Microphone recording and audio stream capture' },
        { name: 'Integrations', description: 'External service integrations' },
      ],
      components: {
        securitySchemes: {
          apiKey: { type: 'apiKey', name: 'x-api-key', in: 'header', description: 'Tenant API key for authentication' },
          tenantId: { type: 'apiKey', name: 'x-tenant-id', in: 'header', description: 'Tenant ID for multi-tenancy' },
        },
      },
    },
  });

  await app.register(swaggerUi, {
    routePrefix: '/api/v1/docs',
    uiConfig: {
      docExpansion: 'list',
      deepLinking: true,
      defaultModelsExpandDepth: 3,
      defaultModelExpandDepth: 3,
    },
    staticCSP: false,
  });

  // Multipart uploads (50 MB per file, max 20 files per request)
  await app.register(multipart, {
    limits: {
      fileSize: parseInt(process.env.MAX_UPLOAD_BYTES || String(50 * 1024 * 1024), 10),
      files: parseInt(process.env.MAX_UPLOAD_FILES || '20', 10),
      fields: 20,
    },
  });

  // Redis-backed rate limiting: the shared driver keeps the counter cluster-wide
  // so limits hold across every API node, falling back to the in-memory shim.
  const rateLimitStore = createRedisRateLimitStoreClass(getApiContext().redis, {
    defaultMax: cfg.rateLimitMax,
    defaultWindowMs: parseWindowMs(cfg.rateLimitWindow),
    namespace: 'api',
  });

  await app.register(rateLimit, {
    max: cfg.rateLimitMax,
    timeWindow: cfg.rateLimitWindow,
    store: rateLimitStore,
    errorResponseBuilder: () => ({
      success: false,
      error: {
        code: 'RATE_LIMIT_EXCEEDED',
        message: 'Too many requests, please try again later.',
      },
    }),
  });

  // Auth configuration
  configureAuth({
    requireAuth: cfg.requireAuth,
    masterApiKey: cfg.masterApiKey,
  });
  registerAuthPlugin(app);

  // Error handler (must be after routes are registered)
  registerErrorHandler(app);

  // ===========================================================================
  // Routes
  // ===========================================================================

  // Health check (no auth required)
  app.get('/api/v1/health', {
    schema: {
      tags: ['Health'],
      summary: 'System health check',
    },
  }, async (request, reply) => {
    let mcpStatus = 'disabled';
    let wsStatus = 'disabled';
    try {
      const ctx = getApiContext();
      if (ctx.mcpServer) {
        mcpStatus = ctx.mcpServer.isRunning() ? 'operational' : 'stopped';
      }
      if (ctx.mcpWebSocket) {
        const metrics = ctx.mcpWebSocket.getMetrics();
        wsStatus = metrics.activeConnections > 0 ? `connected (${metrics.activeConnections} clients)` : 'listening';
      }
    } catch { /* context not ready */ }

    const response: ApiResponse = {
      success: true,
      data: {
        status: 'ok',
        version: OPTIMUS_VERSION.full,
        uptime: process.uptime(),
        memory: process.memoryUsage(),
        nodeVersion: process.version,
        platform: process.platform,
        arch: process.arch,
        cpuCores: os.cpus().length,
        totalMemory: os.totalmem(),
        freeMemory: os.freemem(),
        loadAvg: os.loadavg(),
        components: {
          api: 'healthy',
          agents: 'operational',
          memory: 'operational',
          mcp: mcpStatus,
          websocket: wsStatus,
        },
      },
      meta: {
        timestamp: new Date().toISOString(),
        requestId: request.id as string,
        version: OPTIMUS_VERSION.full,
      },
    };
    return reply.send(response);
  });

  // ===========================================================================
  // MCP Routes (Phase 4 integration — proxy to internal MCPServer)
  // ===========================================================================

  // GET /api/v1/mcp/tools — List all MCP tools (skills + system)
  app.get('/api/v1/mcp/tools', {
    schema: {
      tags: ['MCP'],
      summary: 'List all available MCP tools (skills + system tools)',
    },
  }, async (request, reply) => {
    const ctx = getApiContext();
    const tools = ctx.mcpServer.listTools();
    const response: ApiResponse = {
      success: true,
      data: {
        tools: tools.map(t => ({
          name: t.name,
          description: t.description,
          inputSchema: t.inputSchema,
        })),
        total: tools.length,
      },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: OPTIMUS_VERSION.full },
    };
    return reply.send(response);
  });

  // POST /api/v1/mcp/call — Call an MCP tool by name
  app.post('/api/v1/mcp/call', {
    schema: {
      tags: ['MCP'],
      summary: 'Invoke an MCP tool by name',
      body: {
        type: 'object',
        required: ['tool', 'args'],
        properties: {
          tool: { type: 'string', description: 'MCP tool name' },
          args: { type: 'object', description: 'Tool arguments' },
        },
      },
    },
  }, async (request: FastifyRequest<{ Body: { tool: string; args: Record<string, unknown> } }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const { tool, args } = request.body;

    if (!tool) {
      return reply.status(400).send({
        success: false,
        error: { code: 'MISSING_TOOL', message: 'Tool name is required' },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: OPTIMUS_VERSION.full },
      });
    }

    try {
      const result = await ctx.mcpServer.callTool(tool, args || {});
      const response: ApiResponse = {
        success: true,
        data: { tool, result },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: OPTIMUS_VERSION.full },
      };
      return reply.send(response);
    } catch (err: any) {
      const response: ApiResponse = {
        success: false,
        error: { code: 'MCP_TOOL_ERROR', message: err.message || 'Tool execution failed', details: { tool } },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: OPTIMUS_VERSION.full },
      };
      return reply.status(500).send(response);
    }
  });

  // GET /api/v1/mcp/health — MCP health status
  app.get('/api/v1/mcp/health', {
    schema: {
      tags: ['MCP'],
      summary: 'MCP server and WebSocket health status',
    },
  }, async (request, reply) => {
    const ctx = getApiContext();
    const mcpRunning = ctx.mcpServer.isRunning();
    const tools = ctx.mcpServer.listTools();
    const wsMetrics = ctx.mcpWebSocket.getMetrics();

    const response: ApiResponse = {
      success: true,
      data: {
        server: {
          running: mcpRunning,
          tools: tools.length,
          sessions: ctx.mcpServer.listSessions().length,
        },
        websocket: {
          activeConnections: wsMetrics.activeConnections,
          totalConnections: wsMetrics.totalConnections,
          messagesReceived: wsMetrics.totalMessagesReceived,
          messagesSent: wsMetrics.totalMessagesSent,
          eventsStreamed: wsMetrics.totalEventsStreamed,
          connectedClients: wsMetrics.connectedClients,
        },
      },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: OPTIMUS_VERSION.full },
    };
    return reply.send(response);
  });

  // ===========================================================================
  // Register OpenClaw bridge (before route groups for early processing)
  // ===========================================================================

  registerOpenClawBridge(app);

  // Register all route groups
  registerAgentRoutes(app);
  registerTaskRoutes(app);
  registerChatRoutes(app);
  registerSwarmRoutes(app);
  registerMetricsRoutes(app);
  registerCostRoutes(app);
  registerWorkflowRoutes(app);
  registerMemoryRoutes(app);
  registerProviderRoutes(app);
  registerTenantRoutes(app);
  registerSkillRoutes(app);

  // Auth routes (no auth required for sign-in)
  registerAuthRoutes(app);

  // Phase 5: Attachment & Microphone routes
  registerAttachmentRoutes(app);
  registerMicrophoneRoutes(app);

  // MIMO 2.7: Uploads, RAG knowledge base, external MCP servers
  registerUploadRoutes(app);
  registerRagRoutes(app);
  registerMcpServerRoutes(app);
  registerToolRoutes(app);

  // Optimus 3.0: autonomous agent runtime (loop, subagents, skills, jobs)
  registerAgentLoopRoutes(app);
  registerAgentSkillRoutes(app);
  registerJobRoutes(app);
  registerInfraRoutes(app);
  registerSessionRoutes(app);

  // Integration routes (Slack, Telegram, Google config)
  registerIntegrationRoutes(app);

  // Root redirect — Swagger UI is at /api/v1/docs
  app.get('/', async (_request, reply) => {
    reply.redirect('/api/v1/docs');
  });

  // ===========================================================================
  // Graceful Shutdown (stops MCP WebSocket transport + all services)
  // ===========================================================================

  const gracefulShutdown = async (signal: string) => {
    app.log.info(`Received ${signal}. Shutting down gracefully...`);

    // Stop MCP WebSocket transport and cleanup API context
    await resetApiContext();

    await app.close();
    process.exit(0);
  };

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));

  return app;
}

// =============================================================================
// Start Server (when run directly)
// =============================================================================

async function start(): Promise<void> {
  try {
    const app = await createServer();
    const port = parseInt(process.env.PORT || '3100', 10);
    const host = process.env.HOST || '0.0.0.0';
    const mcpWsPort = parseInt(process.env.MCP_WS_PORT || '3101', 10);

    await app.listen({ port, host });
    console.log(`
╔══════════════════════════════════════════════════════════════════╗
║  🚀 Optimus 3.0 API Server running                              ║
║                                                                  ║
║  HTTP REST:   http://${host === '0.0.0.0' ? 'localhost' : host}:${port}             ║
║  Swagger Docs: http://localhost:${port}/api/v1/docs               ║
║  Health:      http://localhost:${port}/api/v1/health              ║
║  MCP Tools:   http://localhost:${port}/api/v1/mcp/tools           ║
║  MCP Call:    http://localhost:${port}/api/v1/mcp/call            ║
║  MCP Health:  http://localhost:${port}/api/v1/mcp/health          ║
║  MCP WebSocket: ws://localhost:${mcpWsPort}/ws/mcp                ║
║                                                                  ║
║  API v${OPTIMUS_VERSION.full}                                               ║
║  Environment: ${process.env.NODE_ENV || 'development'}                              ║
╚══════════════════════════════════════════════════════════════════╝
    `);
  } catch (err) {
    console.error('Failed to start server:', err);
    process.exit(1);
  }
}

// Start only if run directly (not imported)
const isMainModule = process.argv[1]?.endsWith('index.js') || process.argv[1]?.endsWith('index.ts');
if (isMainModule) {
  start();
}

export { start as startServer };
