// =============================================================================
// MIMO 2.6 REST API — Swarm Routes
// =============================================================================

import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { getApiContext } from '../lib/state.js';
import type { ApiResponse, SwarmStatusResponse, SwarmStartResponse } from '../types/api.js';

export function registerSwarmRoutes(app: FastifyInstance): void {

  // GET /api/v1/swarm/status — Get swarm health
  app.get('/api/v1/swarm/status', async (request, reply) => {
    const ctx = getApiContext();

    try {
      const swarmMetrics = ctx.swarm.getMetrics();
      const config = ctx.swarm.getConfig();
      const agentMetrics = ctx.swarm.getAgentRegistry().getMetrics();
      const health = ctx.observability.getSystemMonitor().getHealth();

      const response: ApiResponse<SwarmStatusResponse> = {
        success: true,
        data: {
          initialized: ctx.swarm.isInitialized(),
          running: true,
          config,
          metrics: swarmMetrics,
          agents: {
            total: agentMetrics.totalAgents,
            online: agentMetrics.activeAgents,
            offline: agentMetrics.totalAgents - agentMetrics.activeAgents,
            busy: agentMetrics.busyAgents,
            idle: agentMetrics.idleAgents,
          },
          health: health.status,
        },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
      };
      return reply.send(response);
    } catch (err: any) {
      const response: ApiResponse = {
        success: false,
        error: { code: 'SWARM_ERROR', message: err.message || 'Swarm status check failed' },
      };
      return reply.status(500).send(response);
    }
  });

  // POST /api/v1/swarm/start — Start swarm and spawn agents
  app.post('/api/v1/swarm/start', async (request, reply) => {
    const ctx = getApiContext();

    await ctx.swarm.start();
    const spawnResults = await ctx.swarm.spawnAllAgents();

    const response: ApiResponse<SwarmStartResponse> = {
      success: true,
      data: {
        agentsSpawned: spawnResults.filter((r) => r.success).length,
        status: 'running',
      },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
    };
    return reply.send(response);
  });

  // POST /api/v1/swarm/stop — Stop swarm
  app.post('/api/v1/swarm/stop', async (request, reply) => {
    const ctx = getApiContext();

    await ctx.swarm.stop();

    const response: ApiResponse = {
      success: true,
      data: { status: 'stopped' },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
    };
    return reply.send(response);
  });
}
