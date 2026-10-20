import React from 'react';
import { motion } from 'framer-motion';
import { useSystemStatus } from './useSystemStatus.js';

export interface HealthMetric {
  label: string;
  value: number;
  unit: string;
  status: 'good' | 'warning' | 'critical';
  icon?: string;
}

interface SystemHealthCardProps {
  metrics?: HealthMetric[];
  title?: string;
}

const defaultMetrics: HealthMetric[] = [
  { label: 'CPU', value: 34, unit: '%', status: 'good', icon: '⚡' },
  { label: 'Memory', value: 62, unit: '%', status: 'warning', icon: '◈' },
  { label: 'Agents Online', value: 47, unit: '/ 50', status: 'good', icon: '◉' },
  { label: 'Queue Depth', value: 12, unit: 'tasks', status: 'good', icon: '▸' },
  { label: 'Error Rate', value: 2.1, unit: '%', status: 'warning', icon: '⚠' },
  { label: 'Avg Latency', value: 1.8, unit: 's', status: 'critical', icon: '◉' },
];

const statusColors: Record<string, { bar: string; text: string; bg: string }> = {
  good: { bar: 'bg-emerald-400', text: 'text-emerald-300', bg: 'bg-emerald-500/10 border-emerald-500/20' },
  warning: { bar: 'bg-amber-400', text: 'text-amber-300', bg: 'bg-amber-500/10 border-amber-500/20' },
  critical: { bar: 'bg-rose-400', text: 'text-rose-300', bg: 'bg-rose-500/10 border-rose-500/20' },
};

export const SystemHealthCard: React.FC<SystemHealthCardProps> = ({
  metrics = defaultMetrics,
  title = 'System Health',
}) => (
  <motion.div
    initial={{ opacity: 0, y: 20 }}
    animate={{ opacity: 1, y: 0 }}
    className="rounded-2xl bg-slate-900/60 backdrop-blur-xl border border-slate-700/30 p-5"
  >
    <h3 className="text-sm font-semibold text-slate-200 mb-4">{title}</h3>
    <div className="grid grid-cols-2 gap-3">
      {metrics.map((m, i) => {
        const sc = statusColors[m.status] ?? statusColors.good;
        return (
          <motion.div
            key={m.label}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.06 }}
            className={`rounded-xl border ${sc.bg} p-3`}
          >
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-1.5">
                <span className="text-xs">{m.icon ?? '◉'}</span>
                <span className="text-[10px] text-slate-500 font-medium">{m.label}</span>
              </div>
              <motion.span
                animate={{ opacity: [0.6, 1, 0.6] }}
                transition={{ duration: 2, repeat: Infinity }}
                className={`w-1.5 h-1.5 rounded-full ${sc.bar}`}
              />
            </div>
            <div className="flex items-baseline gap-1">
              <span className={`text-lg font-bold ${sc.text}`}>{m.value}</span>
              <span className="text-[10px] text-slate-500">{m.unit}</span>
            </div>
            <div className="mt-2 h-1 rounded-full bg-slate-800 overflow-hidden">
              <motion.div
                initial={{ width: 0 }}
                animate={{ width: `${Math.min(m.value * 1.5, 100)}%` }}
                transition={{ delay: i * 0.08, duration: 0.8, ease: 'easeOut' }}
                className={`h-full rounded-full ${sc.bar}`}
                style={{ opacity: 0.6 }}
              />
            </div>
          </motion.div>
        );
      })}
    </div>
  </motion.div>
);

// ─── Live Health Hook ────────────────────────────────────────────────────────

function severityOf(value: number, warn: number, crit: number): HealthMetric['status'] {
  if (value >= crit) return 'critical';
  if (value >= warn) return 'warning';
  return 'good';
}

/** Seconds, tolerating orchestrator values reported in milliseconds. */
function toSeconds(value: number): number {
  if (!value) return 0;
  return +(value > 100 ? value / 1000 : value).toFixed(1);
}

export function useSystemHealthLive(): { metrics: HealthMetric[]; updatedAt: Date } {
  const { status } = useSystemStatus(4000);

  if (!status.online) {
    return {
      metrics: defaultMetrics.map((m) => ({ ...m, value: 0, status: 'warning' as const })),
      updatedAt: new Date(),
    };
  }

  const h = status.health;
  const s = status.swarm;
  const mtr = status.metrics;
  const online = s?.agents.online ?? 0;
  const total = s?.agents.total ?? 0;
  const queue = s?.agents.busy ?? 0;
  const errorRate = mtr?.successRate ? +Math.max(0, 100 - mtr.successRate).toFixed(1) : 0;
  const latency = toSeconds(mtr?.avgLatency ?? 0);

  return {
    metrics: [
      { label: 'CPU', value: h?.cpuPct ?? 0, unit: '%', status: severityOf(h?.cpuPct ?? 0, 70, 90), icon: '⚡' },
      { label: 'Memory', value: h?.memUsedPct ?? 0, unit: '%', status: severityOf(h?.memUsedPct ?? 0, 75, 90), icon: '◈' },
      { label: 'Agents Online', value: online, unit: `/ ${total}`, status: 'good', icon: '◉' },
      { label: 'Queue Depth', value: queue, unit: 'tasks', status: severityOf(queue, 10, 25), icon: '▸' },
      { label: 'Error Rate', value: errorRate, unit: '%', status: severityOf(errorRate, 2, 5), icon: '⚠' },
      { label: 'Avg Latency', value: latency, unit: 's', status: severityOf(latency, 2, 4), icon: '◉' },
    ],
    updatedAt: status.updatedAt ? new Date(status.updatedAt) : new Date(),
  };
}

export default SystemHealthCard;
