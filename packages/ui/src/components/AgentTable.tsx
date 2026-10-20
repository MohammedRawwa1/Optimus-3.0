import React, { useState, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';

export interface AgentRow {
  id: string;
  name: string;
  role: string;
  status: 'online' | 'busy' | 'idle' | 'error' | 'offline';
  tasksCompleted: number;
  tasksFailed: number;
  avgLatency: number;
  provider?: string;
  model?: string;
  uptime?: string;
}

export const DEFAULT_AGENTS: AgentRow[] = [
  { id: 'agent-1', name: 'Alpha-7', role: 'Research', status: 'online', tasksCompleted: 142, tasksFailed: 3, avgLatency: 1.2, provider: 'Anthropic', model: 'Opus', uptime: '6h 23m' },
  { id: 'agent-2', name: 'Beta-3', role: 'Analysis', status: 'busy', tasksCompleted: 89, tasksFailed: 1, avgLatency: 0.8, provider: 'OpenAI', model: 'GPT-4o', uptime: '4h 12m' },
  { id: 'agent-3', name: 'Gamma-9', role: 'Code Gen', status: 'online', tasksCompleted: 256, tasksFailed: 12, avgLatency: 2.1, provider: 'Anthropic', model: 'Sonnet', uptime: '12h 45m' },
  { id: 'agent-4', name: 'Delta-1', role: 'Data Extract', status: 'idle', tasksCompleted: 67, tasksFailed: 0, avgLatency: 0.4, provider: 'Groq', model: 'Llama-3', uptime: '2h 05m' },
  { id: 'agent-5', name: 'Epsilon-5', role: 'Verification', status: 'error', tasksCompleted: 34, tasksFailed: 8, avgLatency: 3.5, provider: 'OpenAI', model: 'GPT-4o-mini', uptime: '1h 33m' },
];

const statusConfig: Record<string, { color: string; glow: string; bg: string }> = {
  online: { color: 'bg-emerald-400', glow: 'shadow-emerald-400/50', bg: 'bg-emerald-500/10 text-emerald-300' },
  busy: { color: 'bg-amber-400', glow: 'shadow-amber-400/50', bg: 'bg-amber-500/10 text-amber-300' },
  idle: { color: 'bg-slate-400', glow: 'shadow-slate-400/50', bg: 'bg-slate-500/10 text-slate-300' },
  error: { color: 'bg-rose-400', glow: 'shadow-rose-400/50', bg: 'bg-rose-500/10 text-rose-300' },
  offline: { color: 'bg-slate-600', glow: 'shadow-slate-600/50', bg: 'bg-slate-600/10 text-slate-400' },
};

type ColumnKey = keyof AgentRow | 'actions';

interface AgentTableProps {
  agents?: AgentRow[];
  onAgentClick?: (id: string) => void;
  onDeleteAgent?: (id: string) => void;
  apiKeyConfigured?: boolean;
  onSpawnClick?: () => void;
}

export const AgentTable: React.FC<AgentTableProps> = ({
  agents = DEFAULT_AGENTS,
  onAgentClick,
  onDeleteAgent,
  apiKeyConfigured = false,
  onSpawnClick,
}) => {
  const [sortBy, setSortBy] = useState<keyof AgentRow>('tasksCompleted');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [confirmingDelete, setConfirmingDelete] = useState<string | null>(null);

  const sorted = useMemo(() => {
    const arr = [...agents];
    arr.sort((a, b) => {
      const aVal = a[sortBy] ?? 0;
      const bVal = b[sortBy] ?? 0;
      if (typeof aVal === 'string' && typeof bVal === 'string') {
        return sortDir === 'asc' ? aVal.localeCompare(bVal) : bVal.localeCompare(aVal);
      }
      return sortDir === 'asc' ? Number(aVal) - Number(bVal) : Number(bVal) - Number(aVal);
    });
    return arr;
  }, [agents, sortBy, sortDir]);

  const toggleSort = (key: keyof AgentRow) => {
    if (sortBy === key) setSortDir(d => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortBy(key);
      setSortDir('desc');
    }
  };

  const columns: { key: ColumnKey; label: string; sortable?: boolean; width?: string }[] = [
    { key: 'name', label: 'Agent', sortable: true, width: 'min-w-[140px]' },
    { key: 'role', label: 'Role', sortable: true, width: 'min-w-[100px]' },
    { key: 'status', label: 'Status', sortable: true, width: 'min-w-[80px]' },
    { key: 'tasksCompleted', label: 'Completed', sortable: true, width: 'min-w-[80px]' },
    { key: 'avgLatency', label: 'Latency', sortable: true, width: 'min-w-[70px]' },
    { key: 'provider', label: 'Provider', sortable: false, width: 'min-w-[90px]' },
    { key: 'uptime', label: 'Uptime', sortable: false, width: 'min-w-[70px]' },
    { key: 'actions', label: '', sortable: false, width: 'min-w-[40px]' },
  ];

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4 }}
      className="rounded-2xl bg-slate-900/60 backdrop-blur-xl border border-slate-700/30 overflow-hidden"
    >
      <div className="p-4 border-b border-slate-700/20 flex items-center justify-between">
        <h3 className="text-sm font-semibold text-slate-200">Active Agents</h3>
        <div className="flex items-center gap-2">
          <motion.button
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
            onClick={onSpawnClick}
            className={`text-xs font-medium transition-colors px-3 py-1 rounded-lg border cursor-pointer
              ${apiKeyConfigured
                ? 'text-blue-400 hover:text-blue-300 bg-blue-500/10 border-blue-500/20 hover:bg-blue-500/20'
                : 'text-amber-400 bg-amber-500/10 border-amber-500/20 hover:bg-amber-500/20'
              }`}
          >
            {apiKeyConfigured ? '+ Spawn Agent' : '🔑 Needs API Key'}
          </motion.button>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr className="border-b border-slate-700/20">
              {columns.map(col => (
                <th
                  key={col.key}
                  onClick={col.sortable ? () => toggleSort(col.key as keyof AgentRow) : undefined}
                  className={`px-4 py-3 text-left text-[10px] font-semibold text-slate-500 uppercase tracking-wider
                    ${col.sortable ? 'cursor-pointer hover:text-slate-300 transition-colors' : ''} ${col.width}`}
                >
                  <span className="flex items-center gap-1">
                    {col.label}
                    {col.sortable && sortBy === col.key && (
                      <span className="text-blue-400">{sortDir === 'asc' ? '↑' : '↓'}</span>
                    )}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <AnimatePresence mode="popLayout">
              {sorted.map((agent, i) => {
                const sc = statusConfig[agent.status];
                return (
                  <motion.tr
                    key={agent.id}
                    layout
                    initial={{ opacity: 0, x: -20 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: 20 }}
                    transition={{ delay: i * 0.03, duration: 0.3 }}
                    onClick={() => onAgentClick?.(agent.id)}
                    className="group border-b border-slate-800/50 hover:bg-slate-800/30 cursor-pointer transition-colors"
                  >
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <motion.div
                          animate={agent.status === 'busy' ? { scale: [1, 1.15, 1] } : {}}
                          transition={{ duration: 2, repeat: Infinity }}
                          className={`w-2 h-2 rounded-full ${sc.color} ${sc.glow} shadow-lg`}
                        />
                        <div>
                          <p className="text-sm font-medium text-slate-200 group-hover:text-white transition-colors">{agent.name}</p>
                          <p className="text-[10px] text-slate-500">{agent.model}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className="text-xs text-slate-400">{agent.role}</span>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`text-[10px] font-medium px-2 py-0.5 rounded-full ${sc.bg}`}>{agent.status}</span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-400">
                      <span className="text-slate-200 font-medium">{agent.tasksCompleted}</span>
                      <span className="text-slate-600 ml-1">/ {agent.tasksFailed} err</span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5">
                        <motion.div
                          initial={{ width: 0 }}
                          animate={{ width: `${Math.min(agent.avgLatency / 4 * 100, 100)}%` }}
                          transition={{ delay: i * 0.05, duration: 0.6 }}
                          className="h-1 rounded-full bg-gradient-to-r from-blue-500 to-purple-500"
                          style={{ width: `${Math.min(agent.avgLatency / 4 * 100, 100)}%` }}
                        />
                        <span className="text-[10px] text-slate-500">{agent.avgLatency.toFixed(1)}s</span>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-400">{agent.provider}</td>
                    <td className="px-4 py-3 text-xs text-slate-500">{agent.uptime}</td>
                    <td className="px-4 py-3 text-right">
                      {onDeleteAgent && (
                        <span className="invisible group-hover:visible">
                          {confirmingDelete === agent.id ? (
                            <div className="flex items-center gap-1.5 justify-end">
                              <motion.button
                                initial={{ opacity: 0, scale: 0.8 }}
                                animate={{ opacity: 1, scale: 1 }}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onDeleteAgent(agent.id);
                                  setConfirmingDelete(null);
                                }}
                                className="text-[9px] px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/30 hover:bg-rose-500/30 transition-colors cursor-pointer"
                              >
                                ✓
                              </motion.button>
                              <motion.button
                                initial={{ opacity: 0, scale: 0.8 }}
                                animate={{ opacity: 1, scale: 1 }}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setConfirmingDelete(null);
                                }}
                                className="text-[9px] px-1.5 py-0.5 rounded bg-slate-700/30 text-slate-400 border border-slate-600/30 hover:bg-slate-700/50 transition-colors cursor-pointer"
                              >
                                ✕
                              </motion.button>
                            </div>
                          ) : (
                            <motion.button
                              whileHover={{ scale: 1.15 }}
                              whileTap={{ scale: 0.9 }}
                              onClick={(e) => {
                                e.stopPropagation();
                                setConfirmingDelete(agent.id);
                              }}
                              className="text-slate-600 hover:text-rose-400 transition-colors cursor-pointer text-xs p-1"
                              title={`Delete ${agent.name}`}
                            >
                              ✕
                            </motion.button>
                          )}
                        </span>
                      )}
                    </td>
                  </motion.tr>
                );
              })}
            </AnimatePresence>
          </tbody>
        </table>
      </div>
    </motion.div>
  );
};

export default AgentTable;
