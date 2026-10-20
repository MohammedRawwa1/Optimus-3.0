import { useEffect, useState } from 'react';

/**
 * Real system status fetched from the orchestrator via /api/system/status.
 * Replaces the previous Math.random()-driven dashboard hooks.
 */
export interface SystemStatus {
  online: boolean;
  source: 'orchestrator' | 'offline';
  error?: string;
  updatedAt?: string;
  health?: {
    status: string;
    uptime: number;
    cpuPct: number;
    memUsedPct: number;
    memory?: Record<string, number>;
    components?: Record<string, string>;
    nodeVersion?: string;
    platform?: string;
  };
  swarm?: {
    initialized: boolean;
    health: string;
    topology: string;
    agents: { total: number; online: number; offline: number; busy: number; idle: number };
    metrics?: Record<string, number>;
  };
  metrics?: {
    totalRequests: number;
    successRate: number;
    avgLatency: number;
    totalCost: number;
    activeAgents: number;
    alerts: Array<Record<string, unknown>>;
    topErrors: Array<Record<string, unknown>>;
    costBreakdown: Array<Record<string, unknown>>;
  };
  agents?: Array<Record<string, unknown>>;
  agentDefinitions?: Record<string, unknown>;
  tasks?: Array<Record<string, unknown>>;
}

const OFFLINE: SystemStatus = { online: false, source: 'offline' };

/**
 * Poll the orchestrator for real system status.
 *
 * `pollMs <= 0` fetches once and never polls — use it when a parent already
 * owns a `useSystemStatus` loop and children just need the derived view.
 */
export function useSystemStatus(pollMs = 5000): { status: SystemStatus; loading: boolean } {
  const [status, setStatus] = useState<SystemStatus>(OFFLINE);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;

    const load = async () => {
      try {
        const res = await fetch('/api/system/status');
        const data = (await res.json()) as SystemStatus;
        if (active) {
          setStatus(data);
          setLoading(false);
        }
      } catch {
        if (active) {
          setStatus(OFFLINE);
          setLoading(false);
        }
      }
    };

    load();
    if (pollMs <= 0) return () => { active = false; };
    const timer = setInterval(load, pollMs);
    return () => { active = false; clearInterval(timer); };
  }, [pollMs]);

  return { status, loading };
}
