'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import {
  PageTransition,
  KpiCard,
  AgentTable,
  TaskTimeline,
  MetricChart,
  CostBreakdown,
  LiveMetrics,
  SystemHealthCard,
  DEFAULT_AGENTS,
  DEFAULT_TASKS,
  DEFAULT_COST_BY_MODEL,
  useSystemStatus,
  useToast,
} from '@optimus/ui';
import { hasApiKeysConfigured } from '@optimus/ui';

function toSeconds(value: number): number {
  if (!value) return 0;
  return +(value > 100 ? value / 1000 : value).toFixed(2);
}

export default function DashboardPage() {
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const [showSpawnModal, setShowSpawnModal] = useState(false);
  const [apiKeysReady, setApiKeysReady] = useState(false);

  // Real chart series accumulated from live orchestrator status (no fake data)
  const [chartData, setChartData] = useState<{
    throughput: { label: string; value: number; secondary: number }[];
    latency: { label: string; value: number }[];
  }>({ throughput: [], latency: [] });

  const { status } = useSystemStatus(5000);
  const { addToast } = useToast();

  useEffect(() => {
    setMounted(true);
    setApiKeysReady(hasApiKeysConfigured());
  }, []);

  useEffect(() => {
    if (!status.online) return;
    const label = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const throughput = status.metrics?.totalRequests ?? 0;
    const busy = status.swarm?.agents.busy ?? 0;
    const latency = toSeconds(status.metrics?.avgLatency ?? 0);
    setChartData((prev) => ({
      throughput: [...prev.throughput.slice(-11), { label, value: throughput, secondary: busy }],
      latency: [...prev.latency.slice(-11), { label, value: latency }],
    }));
  }, [status.updatedAt, status.online, status.metrics?.totalRequests, status.metrics?.avgLatency, status.swarm?.agents.busy]);

  const onlineAgents = status.swarm?.agents.online ?? 0;
  const totalAgents = status.swarm?.agents.total ?? 0;
  const tasksToday = status.metrics?.totalRequests ?? 0;
  const successRate = status.metrics?.successRate ?? 0;
  const latencyNow = toSeconds(status.metrics?.avgLatency ?? 0);
  const costToday = status.metrics?.totalCost ?? 0;
  const live = status.online;

  const handleSpawnAgent = () => {
    if (apiKeysReady) {
      router.push('/agents');
    } else {
      setShowSpawnModal(true);
    }
  };

  return (
    <PageTransition>
      {/* Page Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-white tracking-tight">Dashboard</h1>
          <p className="text-sm text-slate-500 mt-1">Agent swarm status overview</p>
        </div>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-800/50 border border-slate-700/30">
            <div className={`w-2 h-2 rounded-full animate-pulse shadow-lg ${live ? 'bg-emerald-400 shadow-emerald-400/30' : 'bg-slate-500 shadow-slate-500/20'}`} />
            <span className="text-xs text-slate-400">
              {live ? `${onlineAgents} / ${totalAgents} agents online` : 'orchestrator offline'}
            </span>
          </div>
          <button onClick={handleSpawnAgent}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-purple-600 text-white text-xs font-semibold
              hover:from-blue-500 hover:to-purple-500 transition-all shadow-lg shadow-indigo-600/20 cursor-pointer">
            + Spawn Agent
          </button>
        </div>
      </div>

      {/* ═══ Local-Only Mode Banner ═══ */}
      {mounted && !apiKeysReady && (
        <div className="rounded-2xl border border-amber-500/20 bg-amber-500/5 backdrop-blur-sm p-4 mb-6">
          <div className="flex items-start gap-3">
            <span className="text-lg mt-0.5">🛡️</span>
            <div className="flex-1 min-w-0">
              <h3 className="text-sm font-semibold text-amber-300">Local-Only Mode — No API Keys Configured</h3>
              <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                Without provider API keys, you can explore the dashboard, configure settings, browse the
                memory knowledge base, design workflow pipelines, and interact with the chat interface.
                Agent execution, LLM inference, and task processing require at least one API key.
              </p>
              <div className="flex flex-wrap gap-2 mt-3">
                <span className="text-[9px] px-2 py-1 rounded-full bg-emerald-500/10 text-emerald-300 border border-emerald-500/20">✓ Dashboard &amp; Metrics</span>
                <span className="text-[9px] px-2 py-1 rounded-full bg-emerald-500/10 text-emerald-300 border border-emerald-500/20">✓ Settings &amp; Config</span>
                <span className="text-[9px] px-2 py-1 rounded-full bg-emerald-500/10 text-emerald-300 border border-emerald-500/20">✓ Workflow Builder</span>
                <span className="text-[9px] px-2 py-1 rounded-full bg-emerald-500/10 text-emerald-300 border border-emerald-500/20">✓ Memory Browser</span>
                <span className="text-[9px] px-2 py-1 rounded-full bg-blue-500/10 text-blue-300 border border-blue-500/20">✓ Chat (Simulated)</span>
                <span className="text-[9px] px-2 py-1 rounded-full bg-amber-500/10 text-amber-300 border border-amber-500/20">○ Agent Execution</span>
                <span className="text-[9px] px-2 py-1 rounded-full bg-amber-500/10 text-amber-300 border border-amber-500/20">○ LLM Inference</span>
              </div>
              <button onClick={() => router.push('/settings')}
                className="mt-3 text-[10px] px-3 py-1.5 rounded-lg bg-gradient-to-r from-blue-600 to-purple-600 text-white font-semibold
                  hover:from-blue-500 hover:to-purple-500 transition-all cursor-pointer">
                Configure API Keys →
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ═══ API Key Ready Banner (subtle confirmation) ═══ */}
      {mounted && apiKeysReady && (
        <div className="flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-500/5 border border-emerald-500/15 mb-6">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
          <span className="text-[10px] text-emerald-300 font-medium">API keys configured — agents can execute</span>
        </div>
      )}

      {/* KPI Cards — stable values don't cause hydration issues */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <KpiCard title="Active Agents" value={onlineAgents} icon="◆" color="blue" subtitle={`of ${totalAgents} total`} delay={0.05} />
        <KpiCard title="Requests" value={tasksToday} icon="▸" color="emerald" subtitle={`${successRate.toFixed(1)}% success`} delay={0.1} />
        <KpiCard title="Avg Latency" value={latencyNow} unit="s" icon="◉" color="amber" subtitle="live average" delay={0.15} />
        <KpiCard title="Cost" value={+costToday.toFixed(2)} unit="$" icon="⚡" color="rose" subtitle="orchestrator total" delay={0.2} />
      </div>

      {/* Charts Row — only render once mounted */}
      {mounted && chartData.throughput.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-6">
          <MetricChart
            title="Throughput (tasks/min)"
            data={chartData.throughput}
            gradientFrom="rgba(59,130,246,0.25)"
            gradientTo="rgba(59,130,246,0)"
            height={140}
          />
          <MetricChart
            title="Response Latency (s)"
            data={chartData.latency}
            color="#fbbf24"
            gradientFrom="rgba(251,191,36,0.25)"
            gradientTo="rgba(251,191,36,0)"
            height={140}
          />
        </div>
      )}

      {/* Agent Table + Live Metrics */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-6">
        <div className="lg:col-span-2">
          <AgentTable agents={DEFAULT_AGENTS} apiKeyConfigured={apiKeysReady} onSpawnClick={handleSpawnAgent} />
        </div>
        <div className="space-y-4">
          <LiveMetrics />
          <CostBreakdown items={DEFAULT_COST_BY_MODEL} title="Cost by Model" />
        </div>
      </div>

      {/* Task Timeline + System Health */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <TaskTimeline tasks={DEFAULT_TASKS} />
        <SystemHealthCard />
      </div>

      {/* ═══ Spawn Agent Modal (shown when no API keys) ═══ */}
      {showSpawnModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm" onClick={() => setShowSpawnModal(false)}>
          <div className="rounded-2xl bg-slate-900/90 backdrop-blur-2xl border border-slate-700/30 p-6 max-w-md mx-4 shadow-2xl" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                <span className="text-lg">🔑</span> API Key Required
              </h3>
              <button onClick={() => setShowSpawnModal(false)} className="text-slate-500 hover:text-slate-300 transition-colors text-sm cursor-pointer">✕</button>
            </div>
            <div className="space-y-4">
              <div className="rounded-xl bg-amber-500/5 border border-amber-500/20 p-4">
                <p className="text-xs text-slate-300 leading-relaxed">
                  Agent spawning requires at least one LLM provider API key. Agents use these keys to
                  communicate with AI models like Claude, GPT, or DeepSeek for task execution.
                </p>
              </div>
              <div className="rounded-xl bg-slate-800/40 border border-slate-700/20 p-4">
                <p className="text-[10px] text-slate-500 font-medium mb-2">What you can do right now:</p>
                <ul className="space-y-1.5">
                  <li className="flex items-center gap-2 text-[10px] text-slate-400">
                    <span className="text-emerald-400">✓</span> Browse dashboard and metrics
                  </li>
                  <li className="flex items-center gap-2 text-[10px] text-slate-400">
                    <span className="text-emerald-400">✓</span> Design workflow pipelines
                  </li>
                  <li className="flex items-center gap-2 text-[10px] text-slate-400">
                    <span className="text-emerald-400">✓</span> Browse agent memory
                  </li>
                  <li className="flex items-center gap-2 text-[10px] text-slate-400">
                    <span className="text-amber-400">🔒</span> Spawn and manage agents
                  </li>
                </ul>
              </div>
              <div className="flex items-center gap-2">
                <button onClick={() => router.push('/settings')}
                  className="flex-1 px-4 py-2.5 rounded-xl bg-gradient-to-r from-blue-600 to-purple-600 text-white text-[10px] font-semibold
                    hover:from-blue-500 hover:to-purple-500 transition-all cursor-pointer">
                  Configure API Keys
                </button>
                <button onClick={() => setShowSpawnModal(false)}
                  className="px-4 py-2.5 rounded-xl bg-slate-800/50 border border-slate-700/30 text-[10px] text-slate-400
                    hover:text-slate-200 transition-all cursor-pointer">
                  Cancel
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </PageTransition>
  );
}
