import React from 'react';
import { motion } from 'framer-motion';
import { useSystemStatus } from './useSystemStatus.js';

interface LiveMetric {
  label: string;
  value: string;
  change?: string;
  direction?: 'up' | 'down' | 'stable';
  icon?: string;
}

interface LiveMetricsProps {
  metrics?: LiveMetric[];
}

const defaultMetrics: LiveMetric[] = [
  { label: 'Throughput', value: '142', change: '+12', direction: 'up', icon: '▸' },
  { label: 'Avg Response', value: '1.2s', change: '-0.3', direction: 'down', icon: '◉' },
  { label: 'Success Rate', value: '98.7%', change: '+0.4', direction: 'up', icon: '✓' },
  { label: 'Queue', value: '23', change: '-5', direction: 'down', icon: '▦' },
];

function toSeconds(value: number): string {
  if (!value) return '0.0s';
  return `${(value > 100 ? value / 1000 : value).toFixed(1)}s`;
}

/**
 * Real live values sourced from the orchestrator. Explicitly passed-in
 * metrics are shown as-is; otherwise the values come from /api/system/status.
 */
function useLiveValues(metrics?: LiveMetric[]): LiveMetric[] {
  const { status } = useSystemStatus(4000);

  if (metrics && metrics.length > 0) return metrics;
  if (!status.online) return defaultMetrics.map((m) => ({ ...m, value: '—', change: undefined, direction: undefined }));

  const m = status.metrics;
  const s = status.swarm;
  return [
    { label: 'Throughput', value: String(m?.totalRequests ?? 0), icon: '▸' },
    { label: 'Avg Response', value: toSeconds(m?.avgLatency ?? 0), icon: '◉' },
    { label: 'Success Rate', value: `${(m?.successRate ?? 0).toFixed(1)}%`, icon: '✓' },
    { label: 'Queue', value: String(s?.agents.busy ?? 0), icon: '▦' },
  ];
}

const dirColors: Record<string, string> = {
  up: 'text-emerald-400',
  down: 'text-rose-400',
  stable: 'text-slate-400',
};

export const LiveMetrics: React.FC<LiveMetricsProps> = ({ metrics }) => {
  const live = useLiveValues(metrics);
  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      className="rounded-2xl bg-slate-900/60 backdrop-blur-xl border border-slate-700/30 p-5"
    >
      <div className="flex items-center gap-2 mb-4">
        <h3 className="text-sm font-semibold text-slate-200">Live Metrics</h3>
        <motion.div
          animate={{ opacity: [0.4, 1, 0.4] }}
          transition={{ duration: 1.5, repeat: Infinity }}
          className="w-1.5 h-1.5 rounded-full bg-emerald-400"
        />
      </div>
      <div className="space-y-3">
        {live.map((m, i) => (
          <motion.div
            key={m.label}
            initial={{ opacity: 0, x: -10 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: i * 0.07 }}
            className="flex items-center justify-between"
          >
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-500">{m.icon ?? '◉'}</span>
              <span className="text-xs text-slate-400">{m.label}</span>
            </div>
            <div className="flex items-center gap-3">
              <motion.span
                key={m.value}
                initial={{ scale: 1.2, opacity: 0.5 }}
                animate={{ scale: 1, opacity: 1 }}
                className="text-sm font-bold font-mono text-slate-200"
              >
                {m.value}
              </motion.span>
              {m.change && m.direction && (
                <span className={`text-[10px] font-mono ${dirColors[m.direction]}`}>
                  {m.change}
                </span>
              )}
            </div>
          </motion.div>
        ))}
      </div>
    </motion.div>
  );
};

// ─── Grid ────────────────────────────────────────────────────────────────────

interface LiveMetricsGridProps {
  items?: LiveMetric[];
}

export const LiveMetricsGrid: React.FC<LiveMetricsGridProps> = ({ items }) => {
  const live = useLiveValues(items);
  return (
    <div className="grid grid-cols-2 gap-3">
      {live.map((m, i) => (
        <motion.div
          key={m.label}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: i * 0.06 }}
          className="rounded-xl bg-slate-800/50 border border-slate-700/20 p-3"
        >
          <p className="text-[10px] text-slate-500 font-medium mb-1">{m.label}</p>
          <motion.p
            key={m.value}
            initial={{ scale: 1.1 }}
            animate={{ scale: 1 }}
            className="text-lg font-bold font-mono text-slate-200"
          >
            {m.value}
          </motion.p>
          {m.change && m.direction && (
            <span className={`text-[9px] font-medium ${dirColors[m.direction]}`}>
              {m.direction === 'up' ? '↑' : '↓'} {m.change}
            </span>
          )}
        </motion.div>
      ))}
    </div>
  );
};

export default LiveMetrics;
