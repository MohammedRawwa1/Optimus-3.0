/**
 * @/api/system/status — Aggregate dashboard status
 *
 * Fetches real data from the MIMO orchestrator (health, swarm, metrics,
 * agents, tasks) in parallel and returns one normalized payload the dashboard
 * widgets consume. When the orchestrator is unreachable it reports
 * `online: false` instead of inventing numbers.
 */

import { NextResponse } from 'next/server';

const ORCHESTRATOR_API = process.env.ORCHESTRATOR_URL || 'http://localhost:3100';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function getJson<T = any>(path: string): Promise<T | null> {
  try {
    const res = await fetch(`${ORCHESTRATOR_API}${path}`, {
      signal: AbortSignal.timeout?.(4000) ?? AbortSignal.timeout(4000),
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export async function GET(): Promise<NextResponse> {
  const [health, swarm, metrics, agents, tasks] = await Promise.all([
    getJson('/api/v1/health'),
    getJson('/api/v1/swarm/status'),
    getJson('/api/v1/metrics'),
    getJson('/api/v1/agents'),
    getJson('/api/v1/tasks'),
  ]);

  const online = Boolean(health?.success);

  if (!online) {
    return NextResponse.json({
      online: false,
      source: 'offline',
      error:
        `MIMO orchestrator unreachable at ${ORCHESTRATOR_API}. ` +
        'Start it with "pnpm --filter @optimus/api dev:start".',
      updatedAt: new Date().toISOString(),
    });
  }

  const h = health?.data ?? {};
  const s = swarm?.data ?? {};
  const m = metrics?.data ?? {};
  const summary = m.summary ?? {};

  const totalMem = h.totalMemory ?? 0;
  const freeMem = h.freeMemory ?? 0;
  const memUsedPct = totalMem > 0 ? Math.round(((totalMem - freeMem) / totalMem) * 100) : 0;
  const loadAvg = Array.isArray(h.loadAvg) ? h.loadAvg[0] : 0;
  const cpuPct = h.cpuCores ? Math.min(100, Math.round((loadAvg / h.cpuCores) * 100)) : 0;

  return NextResponse.json({
    online: true,
    source: 'orchestrator',
    updatedAt: new Date().toISOString(),
    health: {
      status: h.status ?? 'unknown',
      uptime: h.uptime ?? 0,
      cpuPct,
      memUsedPct,
      memory: h.memory ?? {},
      components: h.components ?? {},
      nodeVersion: h.nodeVersion,
      platform: h.platform,
    },
    swarm: {
      initialized: s.initialized ?? false,
      health: s.health ?? 'unknown',
      topology: s.config?.topology ?? 'hierarchical-mesh',
      agents: s.agents ?? { total: 0, online: 0, offline: 0, busy: 0, idle: 0 },
      metrics: s.metrics ?? {},
    },
    metrics: {
      totalRequests: summary.totalRequests ?? 0,
      successRate: summary.successRate ?? 0,
      avgLatency: summary.avgLatency ?? 0,
      totalCost: summary.totalCost ?? 0,
      activeAgents: summary.activeAgents ?? 0,
      alerts: m.alerts ?? [],
      topErrors: m.topErrors ?? [],
      costBreakdown: m.costBreakdown ?? [],
    },
    agents: agents?.data?.agents ?? [],
    agentDefinitions: agents?.data?.definitions ?? {},
    tasks: tasks?.data?.tasks ?? [],
  });
}
