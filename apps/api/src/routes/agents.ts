// =============================================================================
// MIMO 2.6 REST API — Agent Routes
// =============================================================================

import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { getApiContext } from '../lib/state.js';
import type { ApiResponse, CreateAgentRequest, AgentListResponse } from '../types/api.js';
import {
  type AgentDefinition, type AgentId, type AgentState,
  type Result, success, failure,
} from '@optimus/core';

// =============================================================================
// Schema
// =============================================================================

const agentTags = ['Agents'];

const createAgentSchema = {
  tags: agentTags,
  summary: 'Register a new agent',
  body: {
    type: 'object',
    required: ['name', 'role', 'domain', 'description'],
    properties: {
      id: { type: 'string' },
      name: { type: 'string' },
      role: { type: 'string' },
      domain: { type: 'string' },
      description: { type: 'string' },
      capabilities: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            description: { type: 'string' },
            version: { type: 'string' },
          },
        },
      },
      config: { type: 'object' },
      tenantId: { type: 'string' },
    },
  },
};

const listAgentsSchema = {
  tags: agentTags,
  summary: 'List all agents',
  querystring: {
    type: 'object',
    properties: {
      status: { type: 'string', enum: ['idle', 'busy', 'error', 'offline', 'initializing'] },
      domain: { type: 'string' },
    },
  },
};

// =============================================================================
// Routes
// =============================================================================

export function registerAgentRoutes(app: FastifyInstance): void {

  // POST /api/v1/agents — Register a new agent
  app.post('/api/v1/agents', { schema: createAgentSchema }, async (request: FastifyRequest<{ Body: CreateAgentRequest }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const body = request.body;

    const definition: AgentDefinition = {
      id: body.id || `agent-${Date.now().toString(36)}`,
      name: body.name,
      role: body.role,
      domain: body.domain,
      description: body.description,
      capabilities: body.capabilities || [],
      config: {
        maxConcurrency: body.config?.maxConcurrency ?? 1,
        timeout: body.config?.timeout ?? 30000,
        retryAttempts: body.config?.retryAttempts ?? 3,
        allowedTools: body.config?.allowedTools ?? [],
        model: body.config?.model,
        temperature: body.config?.temperature,
      },
    };

    const result = await ctx.swarm.getAgentRegistry().register(definition);
    if (!result.success) {
      const response: ApiResponse = { success: false, error: { code: 'AGENT_REGISTRATION_FAILED', message: result.error?.message || 'Registration failed' } };
      return reply.status(409).send(response);
    }

    const response: ApiResponse<AgentState> = {
      success: true,
      data: result.value,
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
    };
    return reply.status(201).send(response);
  });

  // GET /api/v1/agents — List all agents
  app.get('/api/v1/agents', { schema: listAgentsSchema }, async (request: FastifyRequest<{ Querystring: { status?: string; domain?: string } }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const registry = ctx.swarm.getAgentRegistry();
    const { status, domain } = request.query;

    let agents: AgentState[];
    if (status) {
      agents = registry.listAgents(status as any);
    } else {
      agents = registry.listAgents();
    }

    // Build definitions as a plain object (Map is not JSON-serializable)
    const definitions: Record<string, AgentDefinition> = {};
    for (const agent of agents) {
      const def = registry.getDefinition(agent.id);
      if (def) definitions[agent.id] = def;
    }

    // Filter by domain if specified
    if (domain) {
      const domainAgentIds = new Set(
        Object.values(definitions)
          .filter((d) => d.domain === domain)
          .map((d) => d.id)
      );
      agents = agents.filter((a) => domainAgentIds.has(a.id));
    }

    const metrics = registry.getMetrics();

    const response: ApiResponse<AgentListResponse> = {
      success: true,
      data: {
        agents,
        definitions,
        metrics: {
          total: metrics.totalAgents,
          active: metrics.activeAgents,
          idle: metrics.idleAgents,
          busy: metrics.busyAgents,
          error: metrics.errorAgents,
        },
      },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
    };
    return reply.send(response);
  });

  // GET /api/v1/agents/:id — Get agent detail
  app.get('/api/v1/agents/:id', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const registry = ctx.swarm.getAgentRegistry();
    const { id } = request.params;

    const state = registry.getAgent(id);
    if (!state) {
      const response: ApiResponse = { success: false, error: { code: 'AGENT_NOT_FOUND', message: `Agent '${id}' not found` } };
      return reply.status(404).send(response);
    }

    const definition = registry.getDefinition(id);
    const healthStatus = registry.getHealthStatus().get(id);

    const response: ApiResponse = {
      success: true,
      data: { state, definition, healthy: healthStatus },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
    };
    return reply.send(response);
  });

  // DELETE /api/v1/agents/:id — Unregister agent
  app.delete('/api/v1/agents/:id', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const registry = ctx.swarm.getAgentRegistry();
    const { id } = request.params;

    const result = await registry.unregister(id);
    if (!result.success) {
      const response: ApiResponse = { success: false, error: { code: 'AGENT_NOT_FOUND', message: result.error?.message || `Agent '${id}' not found` } };
      return reply.status(404).send(response);
    }

    const response: ApiResponse = {
      success: true,
      data: { deleted: true, agentId: id },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
    };
    return reply.send(response);
  });
}
