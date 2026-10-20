'use client';

import React from 'react';
import { motion } from 'framer-motion';
import { AlertsBar, alertsFromStatus, type SystemStatus } from '@optimus/ui';

/**
 * Slim status strip above the page content.
 *
 * Everything here is real: connection state, uptime and agent counts come from
 * the orchestrator via /api/system/status. When the API is unreachable it says
 * so instead of showing a green dot.
 */

function formatUptime(seconds?: number): string {
  if (!seconds || seconds <= 0) return '—';
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

interface TopBarProps {
  status: SystemStatus;
  loading: boolean;
}

function Chip({ label, value, title }: { label: string; value: string; title?: string }) {
  return (
    <div className="hidden sm:flex items-center gap-1.5" title={title}>
      <span className="text-[10px] uppercase tracking-wider text-slate-600">{label}</span>
      <span className="text-[11px] font-mono font-semibold text-slate-300">{value}</span>
    </div>
  );
}

export function TopBar({ status, loading }: TopBarProps) {
  const online = status.online;
  const agents = status.swarm?.agents;
  const memUsedPct = status.health?.memUsedPct;
  const alerts = alertsFromStatus(status);

  const dotColor = loading ? 'bg-slate-500' : online ? 'bg-emerald-400' : 'bg-rose-400';
  const dotGlow = loading ? 'rgba(100,116,139,0.4)' : online ? 'rgba(52,211,153,0.5)' : 'rgba(251,113,133,0.5)';
  const stateLabel = loading ? 'Connecting…' : online ? 'Live' : 'Offline';

  return (
    <div className="shrink-0 border-b border-slate-700/20 bg-slate-900/70 backdrop-blur-xl">
      <div className="flex h-11 items-center gap-4 px-4">
        <div
          className="flex items-center gap-2"
          title={online ? 'Connected to the Optimus orchestrator' : status.error || 'Orchestrator unreachable'}
        >
          <motion.span
            animate={online ? { scale: [1, 1.35, 1] } : { scale: 1 }}
            transition={online ? { duration: 2, repeat: Infinity, ease: 'easeInOut' } : {}}
            className={`h-1.5 w-1.5 rounded-full ${dotColor}`}
            style={{ boxShadow: `0 0 8px ${dotGlow}` }}
          />
          <span className={`text-[11px] font-semibold ${online ? 'text-emerald-300' : loading ? 'text-slate-400' : 'text-rose-300'}`}>
            {stateLabel}
          </span>
        </div>

        <span className="h-4 w-px bg-slate-700/40" />

        <Chip label="Uptime" value={formatUptime(status.health?.uptime)} title="Orchestrator process uptime" />
        <Chip
          label="Agents"
          value={agents ? `${agents.online}/${agents.total}` : '—'}
          title="Swarm agents online / total"
        />
        <Chip
          label="Mem"
          value={typeof memUsedPct === 'number' ? `${Math.round(memUsedPct)}%` : '—'}
          title="Process memory used"
        />
        {status.swarm?.topology && (
          <Chip label="Topology" value={status.swarm.topology} title="Active swarm topology" />
        )}

        <div className="ml-auto flex items-center gap-3">
          <a
            href="http://localhost:3100/api/v1/docs"
            target="_blank"
            rel="noopener noreferrer"
            className="hidden md:inline text-[10px] font-medium text-slate-500 hover:text-slate-300 transition-colors"
          >
            API Docs ↗
          </a>
        </div>
      </div>

      {/* Real alerts only — the bar renders nothing when the history is empty. */}
      <AlertsBar alerts={alerts} />
    </div>
  );
}

export default TopBar;
