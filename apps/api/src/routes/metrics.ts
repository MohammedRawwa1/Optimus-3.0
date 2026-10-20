// =============================================================================
// MIMO 2.6 REST API — Metrics Routes (SSE Realtime)
// =============================================================================

import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { getApiContext, formatSSE } from '../lib/state.js';
import type { ApiResponse, MetricsDashboardResponse } from '../types/api.js';
import { globalEventBus, EventBus, type MimoEvent } from '@optimus/core';

export function registerMetricsRoutes(app: FastifyInstance): void {

  // GET /api/v1/metrics — Dashboard metrics (time-windowed)
  app.get('/api/v1/metrics', async (request: FastifyRequest<{ Querystring: { window?: string } }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const window = request.query.window || '1h';

    // Get observability snapshot
    const snapshot = ctx.observability.getLatestSnapshot();
    const systemHealth = ctx.observability.getSystemMonitor().getHealth();
    const costSummary = ctx.cost.getGlobalSummary(3600000);

    const response: ApiResponse<MetricsDashboardResponse> = {
      success: true,
      data: {
        timeframe: window,
        summary: {
          totalRequests: snapshot?.metrics?.['task.count']?.count || 0,
          successRate: systemHealth.errorsLastMinute > 5 ? 95 : 99,
          avgLatency: systemHealth.averageResponseTime || 0,
          totalCost: costSummary.totalCost,
          activeAgents: systemHealth.activeAgents,
        },
        latency: snapshot ? [{
          timestamp: new Date(snapshot.timestamp).toISOString(),
          p50: snapshot.metrics?.['llm.duration']?.p50 || 0,
          p95: snapshot.metrics?.['llm.duration']?.p95 || 0,
          p99: snapshot.metrics?.['llm.duration']?.p99 || 0,
        }] : [],
        requestsByModel: [],
        costBreakdown: costSummary.totalCost > 0
          ? [{ category: 'all', cost: costSummary.totalCost, pct: 100 }]
          : [],
        topErrors: ctx.observability.getTopErrors(10),
        alerts: ctx.observability.getAlertHistory(10),
      },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
    };
    return reply.send(response);
  });

  // GET /api/v1/metrics/realtime — SSE stream of live metrics
  app.get('/api/v1/metrics/realtime', async (request, reply) => {
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });

    let connectionActive = true;
    request.raw.on('close', () => { connectionActive = false; });

    const sseWrite = (event: string, data: unknown, id?: string) => {
      if (!connectionActive || reply.raw.destroyed) return;
      reply.raw.write(formatSSE(event, data, id));
    };

    // Send initial connected event
    sseWrite('connected', { status: 'streaming', timestamp: Date.now() }, 'init');

    // Subscribe to system events
    const eventTypes = [
      'system:info', 'system:warn', 'system:error',
      'agent:status-changed', 'task:completed', 'task:failed',
    ];

    // Listen for events and forward as SSE
    const handler = (event: MimoEvent) => {
      sseWrite('metric:point', {
        type: event.type,
        data: event.data,
        timestamp: event.timestamp,
      });
    };

    const unsubscribers = eventTypes.map((type) =>
      globalEventBus.on(type as any, handler)
    );

    // Heartbeat every 30s
    const heartbeat = setInterval(() => {
      sseWrite('heartbeat', { timestamp: Date.now() });
    }, 30000);

    // Cleanup on close
    request.raw.on('close', () => {
      clearInterval(heartbeat);
      unsubscribers.forEach((unsub) => unsub());
    });
  });

  // GET /api/v1/metrics/alerts — Active alerts
  app.get('/api/v1/metrics/alerts', async (request, reply) => {
    const ctx = getApiContext();

    const response: ApiResponse = {
      success: true,
      data: {
        alerts: ctx.observability.getAlertHistory(50),
        rules: ctx.observability.getAlertRules(),
      },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
    };
    return reply.send(response);
  });
}
