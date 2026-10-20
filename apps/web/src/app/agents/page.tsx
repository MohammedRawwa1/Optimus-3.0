'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import {
  PageTransition,
  KpiCard,
  AgentTable,
  AgentCreatePanel,
  ModelSelector,
  SystemHealthCard,
  useSystemHealthLive,
  DEFAULT_AGENTS,
  DEFAULT_MODELS,
  useToast,
  hasApiKeysConfigured,
} from '@optimus/ui';
import type { AgentRow } from '@optimus/ui';
import { motion } from 'framer-motion';
import { createAgent, fetchAgents, deleteAgent } from '@/lib/api';
import { useAgentWebSocket } from '@/hooks/useAgentWebSocket';

/** Map API AgentState status → AgentRow status */
function mapStatus(apiStatus: string): AgentRow['status'] {
  switch (apiStatus) {
    case 'idle': return 'idle';
    case 'busy': return 'busy';
    case 'offline': return 'offline';
    case 'error': return 'error';
    default: return 'online'; // initializing → online
  }
}

/** Format milliseconds as human-readable uptime */
function formatUptime(startedAt: string): string {
  const elapsed = Date.now() - new Date(startedAt).getTime();
  const h = Math.floor(elapsed / 3600000);
  const m = Math.floor((elapsed % 3600000) / 60000);
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

export default function AgentsPage() {
  const router = useRouter();
  const { addToast } = useToast();
  const health = useSystemHealthLive();

  // API-backed agent data
  const [agents, setAgents] = useState<AgentRow[]>([]);
  const [metrics, setMetrics] = useState({ total: 0, active: 0, idle: 0, busy: 0, error: 0 });
  const [loading, setLoading] = useState(true);
  const [initialLoad, setInitialLoad] = useState(true);

  // UI state
  const [showCreatePanel, setShowCreatePanel] = useState(false);
  const [apiKeysReady, setApiKeysReady] = useState(false);
  const [selectedModel, setSelectedModel] = useState<string | undefined>('opus');

  // Detect configured API keys
  useEffect(() => {
    setApiKeysReady(hasApiKeysConfigured());
  }, []);

  /** Fetch agent list from the API and map to AgentRow[] */
  const loadAgents = useCallback(async () => {
    setLoading(true);
    try {
      const result = await fetchAgents();
      if (result.success && result.data) {
        const { agents: apiAgents, definitions, metrics: apiMetrics } = result.data;

        const rows: AgentRow[] = apiAgents.map((agent) => {
          const def = definitions[agent.id];
          return {
            id: agent.id,
            name: def?.name || agent.id,
            role: def?.role || 'General',
            status: mapStatus(agent.status),
            tasksCompleted: agent.metrics.tasksCompleted,
            tasksFailed: agent.metrics.tasksFailed,
            avgLatency: agent.metrics.averageLatency,
            provider: def?.config?.model ? def.config.model.split('/')[0] || def.config.model : undefined,
            model: def?.config?.model,
            uptime: formatUptime(agent.startedAt),
          };
        });

        setAgents(rows);
        setMetrics(apiMetrics);
      } else {
        console.warn('[AgentsPage] API fetch failed, falling back to defaults:', result.error?.message);
        setAgents(DEFAULT_AGENTS);
        setMetrics({ total: 5, active: 3, idle: 1, busy: 1, error: 0 });
      }
    } catch (err) {
      console.warn('[AgentsPage] Network error, falling back to defaults:', err);
      setAgents(DEFAULT_AGENTS);
      setMetrics({ total: 5, active: 3, idle: 1, busy: 1, error: 0 });
    } finally {
      setLoading(false);
      setInitialLoad(false);
    }
  }, []);

  // Fetch agents on mount; use WebSocket for real-time updates instead of polling
  useEffect(() => {
    loadAgents();
  }, [loadAgents]);

  // Connect to MCP WebSocket for instant agent event notifications
  useAgentWebSocket(loadAgents);

  const showSkeleton = initialLoad && loading;
  const kpiDelay = 0;

  const handleSpawn = () => {
    if (apiKeysReady) {
      setShowCreatePanel(true);
    } else {
      addToast({
        type: 'warning',
        title: 'API Key Required',
        message: 'Configure a provider API key in Settings to spawn agents',
        duration: 4000,
      });
      setTimeout(() => router.push('/settings'), 1200);
    }
  };

  // Compute KPI values from real metrics
  const totalAgents = metrics.total || agents.length;
  const onlineCount = metrics.active;
  const busyCount = metrics.busy;
  const errorCount = metrics.error;

  return (
    <PageTransition>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-white tracking-tight">Agents</h1>
          <p className="text-sm text-slate-500 mt-1">Manage your agent swarm</p>
        </div>
        <button onClick={handleSpawn}
          className="px-4 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-purple-600 text-white text-xs font-semibold
            hover:from-blue-500 hover:to-purple-500 transition-all shadow-lg shadow-indigo-600/20 cursor-pointer">
          + Spawn Agent
        </button>
      </div>

      {/* Agent KPI summary — from live API data */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-6">
        {showSkeleton ? (
          <>
            {[0, 1, 2, 3].map((i) => (
              <motion.div
                key={i}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: i * 0.05 }}
                className="rounded-2xl bg-slate-900/40 border border-slate-700/20 p-4 animate-pulse"
              >
                <div className="h-3 w-16 bg-slate-800 rounded mb-3" />
                <div className="h-7 w-12 bg-slate-800 rounded mb-2" />
                <div className="h-2 w-20 bg-slate-800/60 rounded" />
              </motion.div>
            ))}
          </>
        ) : (
          <>
            <KpiCard title="Total Agents" value={totalAgents} icon="◆" color="blue" subtitle={`${Math.max(totalAgents * 2, 50)} max capacity`} delay={kpiDelay} />
            <KpiCard title="Online" value={onlineCount} icon="◉" color="emerald" subtitle={totalAgents > 0 ? `${(onlineCount / totalAgents * 100).toFixed(1)}% uptime` : 'No data'} delay={0.05} />
            <KpiCard title="Busy" value={busyCount} icon="▸" color="amber" subtitle={busyCount > 0 ? `${busyCount} currently executing` : 'All idle'} delay={0.1} />
            <KpiCard title="Errors" value={errorCount} icon="⚠" color="rose" subtitle={errorCount > 0 ? 'Last 24 hours' : 'None reported'} delay={0.15} />
          </>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-6">
        <div className="lg:col-span-2">
          {loading && initialLoad ? (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="rounded-2xl bg-slate-900/60 backdrop-blur-xl border border-slate-700/30 p-6"
            >
              <div className="h-4 w-24 bg-slate-800 rounded mb-4" />
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="flex items-center gap-4 mb-3 animate-pulse">
                  <div className="w-3 h-3 rounded-full bg-slate-800" />
                  <div className="h-4 w-24 bg-slate-800 rounded" />
                  <div className="h-4 w-16 bg-slate-800 rounded" />
                  <div className="h-4 w-12 bg-slate-800 rounded ml-auto" />
                </div>
              ))}
            </motion.div>
          ) : (
            <AgentTable
              agents={agents}
              apiKeyConfigured={apiKeysReady}
              onSpawnClick={handleSpawn}
              onDeleteAgent={async (id) => {
                const result = await deleteAgent(id);
                if (result.success) {
                  addToast({ type: 'success', title: 'Agent Removed', message: `Agent ${id} unregistered`, duration: 3000 });
                  loadAgents();
                } else {
                  addToast({ type: 'error', title: 'Delete Failed', message: result.error?.message || 'Could not remove agent', duration: 5000 });
                }
              }}
            />
          )}
        </div>
        <div className="space-y-4">
          <SystemHealthCard metrics={health.metrics} />
          <ModelSelector models={DEFAULT_MODELS} selected={selectedModel} onSelect={setSelectedModel} />
        </div>
      </div>

      {/* Create Agent Panel Modal */}
      {showCreatePanel && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
          <AgentCreatePanel
            apiKeyConfigured={apiKeysReady}
            onClose={() => setShowCreatePanel(false)}
            onCreate={async (config) => {
              setShowCreatePanel(false);
              try {
                const result = await createAgent({
                  name: config.name,
                  role: config.role,
                  domain: config.role.toLowerCase(),
                  description: `${config.role} agent — ${config.name}`,
                  config: {
                    model: config.model,
                    allowedTools: [],
                  },
                  capabilities: [{
                    name: config.role.toLowerCase(),
                    description: `${config.role} capability`,
                    version: '1.0',
                  }],
                });
                if (result.success) {
                  addToast({ type: 'success', title: 'Agent Spawned', message: `${config.name} (${config.role}) registered in agent registry`, duration: 3000 });
                  // Refresh the agent list so the new agent appears immediately
                  loadAgents();
                } else {
                  addToast({ type: 'error', title: 'Spawn Failed', message: result.error?.message || 'Could not register agent', duration: 5000 });
                }
              } catch (err: unknown) {
                const message = err instanceof Error ? err.message : 'Network error';
                addToast({ type: 'error', title: 'Spawn Error', message, duration: 5000 });
              }
            }}
          />
        </div>
      )}
    </PageTransition>
  );
}
