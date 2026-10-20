'use client';

import React, { useEffect, useState } from 'react';
import {
  KpiCard, TaskTimeline, MetricChart,
  Footer, AlertsBar, useLiveAlerts, HeaderBadge,
  SystemHealthCard, useSystemHealthLive, useSystemStatus,
} from '@optimus/ui';

// =============================================================================
// Types
// =============================================================================

interface SwarmNode {
  id: string;
  name: string;
  role: string;
  status: 'online' | 'busy' | 'error' | 'offline';
  connections: string[];
  metrics: {
    tasksCompleted: number;
    tasksAssigned: number;
    avgLatency: number;
    tokensUsed: number;
  };
  domain: string;
}

interface SwarmTopology {
  type: 'hierarchical-mesh' | 'star' | 'mesh' | 'tree' | 'ring';
  nodes: SwarmNode[];
  description: string;
}

// =============================================================================
// Topology Visualization Components
// =============================================================================

function TopologyGraph({ topology }: { topology: SwarmTopology }) {
  const xCenter = 300;
  const yCenter = 160;

  // Position nodes based on topology
  const getNodePosition = (index: number, total: number) => {
    switch (topology.type) {
      case 'hierarchical-mesh': {
        // Coordinator at top, agents in two rows below
        if (index === 0) return { x: xCenter, y: 40 };
        const cols = Math.ceil((total - 1) / 2);
        const row = Math.floor((index - 1) / cols);
        const col = (index - 1) % cols;
        const xOffset = cols > 1 ? 200 : 0;
        return {
          x: xCenter - xOffset + (col * (400 / Math.max(cols - 1, 1))),
          y: row === 0 ? 110 : 210,
        };
      }
      case 'star': {
        const angle = (2 * Math.PI * index) / total - Math.PI / 2;
        const radius = index === 0 ? 0 : 120;
        return {
          x: xCenter + radius * Math.cos(angle),
          y: yCenter + radius * Math.sin(angle),
        };
      }
      case 'mesh': {
        const cols = Math.ceil(Math.sqrt(total));
        const row = Math.floor(index / cols);
        const col = index % cols;
        return {
          x: 80 + col * (440 / Math.max(cols - 1, 1)),
          y: 30 + row * (260 / Math.max(Math.ceil(total / cols) - 1, 1)),
        };
      }
      case 'tree': {
        const level = Math.floor(Math.log2(index + 1));
        const posInLevel = index + 1 - Math.pow(2, level);
        const nodesInLevel = Math.pow(2, level);
        const xSpan = 400 / (nodesInLevel + 1);
        return {
          x: 60 + xSpan * (posInLevel + 1),
          y: 30 + level * 65,
        };
      }
      case 'ring': {
        const angle = (2 * Math.PI * index) / total - Math.PI / 2;
        return {
          x: xCenter + 150 * Math.cos(angle),
          y: yCenter + 110 * Math.sin(angle),
        };
      }
    }
  };

  const getStatusColor = (status: SwarmNode['status']) => {
    switch (status) {
      case 'online': return '#22c55e';
      case 'busy': return '#f59e0b';
      case 'error': return '#ef4444';
      case 'offline': return '#64748b';
    }
  };

  return (
    <div className="glass rounded-xl p-4 sm:p-5 overflow-hidden">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h3 className="font-semibold text-white text-sm sm:text-base">Swarm Topology</h3>
          <p className="text-xs text-slate-400 capitalize">{topology.type.replace('-', ' ')} · {topology.nodes.length} agents</p>
        </div>
        <div className="flex items-center gap-3 text-xs text-slate-500">
          <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-emerald-400" /> Online</span>
          <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-amber-400" /> Busy</span>
          <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-red-400" /> Error</span>
        </div>
      </div>

      <div className="relative w-full" style={{ height: 300 }}>
        <svg className="w-full h-full" viewBox="0 0 600 300" preserveAspectRatio="xMidYMid meet">
          {/* Connection lines */}
          {topology.nodes.map((node, i) => {
            const pos = getNodePosition(i, topology.nodes.length);
            return node.connections.map((targetId) => {
              const targetIdx = topology.nodes.findIndex(n => n.id === targetId);
              if (targetIdx < 0) return null;
              const targetPos = getNodePosition(targetIdx, topology.nodes.length);
              return (
                <line
                  key={`${node.id}-${targetId}`}
                  x1={pos.x} y1={pos.y}
                  x2={targetPos.x} y2={targetPos.y}
                  stroke={getStatusColor(node.status)}
                  strokeWidth="1.5"
                  strokeOpacity="0.3"
                  className="transition-all duration-500"
                />
              );
            });
          })}

          {/* Agent nodes */}
          {topology.nodes.map((node, i) => {
            const pos = getNodePosition(i, topology.nodes.length);
            const isCoordinator = node.role === 'Master Coordinator';
            const nodeSize = isCoordinator ? 32 : 26;
            const color = getStatusColor(node.status);

            return (
              <g key={node.id} className="transition-all duration-300 hover:scale-110" style={{ cursor: 'pointer' }}>
                {/* Glow */}
                <circle cx={pos.x} cy={pos.y} r={nodeSize + 6}
                  fill="none"
                  stroke={color}
                  strokeWidth="1"
                  strokeOpacity="0.3"
                  className="animate-pulse-slow"
                />
                {/* Node circle */}
                <circle cx={pos.x} cy={pos.y} r={nodeSize}
                  fill={color}
                  fillOpacity="0.15"
                  stroke={color}
                  strokeWidth="2"
                />
                {/* Initials */}
                <text x={pos.x} y={pos.y} textAnchor="middle" dominantBaseline="central"
                  fill="#e2e8f0"
                  fontSize={isCoordinator ? '11' : '9'}
                  fontWeight="bold"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {node.name.split(/[-\s]/).map(s => s[0]).join('').toUpperCase().slice(0, 2)}
                </text>
                {/* Agent name */}
                <text x={pos.x} y={pos.y + nodeSize + 14} textAnchor="middle"
                  fill="#94a3b8"
                  fontSize="9"
                  fontFamily="Inter, sans-serif"
                >
                  {node.name}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

// =============================================================================
// Agent Status Cards
// =============================================================================

function AgentStatusCards({ agents }: { agents: SwarmNode[] }) {
  return (
    <div className="glass rounded-xl p-4 sm:p-5">
      <h3 className="font-semibold text-white text-sm sm:text-base mb-4">Agent Status</h3>
      <div className="space-y-2">
        {agents.map((agent) => {
          const statusColor = {
            online: 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.4)]' as const,
            busy: 'bg-amber-400' as const,
            error: 'bg-red-400 animate-pulse-slow' as const,
            offline: 'bg-slate-500' as const,
          }[agent.status];

          const bgColor = {
            online: 'from-emerald-500/10 to-emerald-600/5 border-emerald-500/10' as const,
            busy: 'from-amber-500/10 to-amber-600/5 border-amber-500/10' as const,
            error: 'from-red-500/10 to-red-600/5 border-red-500/10' as const,
            offline: 'from-slate-500/10 to-slate-600/5 border-slate-500/10' as const,
          }[agent.status];

          return (
            <div key={agent.id} className={`flex items-center justify-between p-3 rounded-lg bg-gradient-to-br ${bgColor} border`}>
              <div className="flex items-center gap-3 min-w-0">
                <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${statusColor}`} />
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-medium text-white truncate">{agent.name}</div>
                  <div className="text-[10px] sm:text-xs text-slate-400 truncate">{agent.role} · {agent.domain}</div>
                </div>
              </div>
              <div className="flex items-center gap-4 sm:gap-6 text-[10px] sm:text-xs text-slate-400 shrink-0">
                <div className="text-right">
                  <div className="text-white font-mono">{agent.metrics.tasksCompleted}</div>
                  <div className="text-slate-500">tasks</div>
                </div>
                <div className="text-right">
                  <div className="text-white font-mono">{agent.metrics.avgLatency.toFixed(1)}s</div>
                  <div className="text-slate-500">latency</div>
                </div>
                <div className="text-right hidden sm:block">
                  <div className="text-white font-mono">{(agent.metrics.tokensUsed / 1000).toFixed(0)}K</div>
                  <div className="text-slate-500">tokens</div>
                </div>
                <span className={`capitalize text-[10px] px-2 py-0.5 rounded-full ${
                  agent.status === 'online' ? 'bg-emerald-500/10 text-emerald-300' :
                  agent.status === 'busy' ? 'bg-amber-500/10 text-amber-300' :
                  agent.status === 'error' ? 'bg-red-500/10 text-red-300' :
                  'bg-slate-500/10 text-slate-300'
                }`}>
                  {agent.status}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// =============================================================================
// Communication / Message Flow
// =============================================================================

function MessageFlow({ agents }: { agents: SwarmNode[] }) {
  const recentMessages = [
    { from: 'Coordinator-1', to: 'Alpha-1', content: 'Research: analyze market trends for Q3', time: '1m ago', type: 'task-assign' as const },
    { from: 'Coordinator-1', to: 'Beta-1', content: 'Deploy: roll out security patch v2.1.3', time: '3m ago', type: 'task-assign' as const },
    { from: 'Gamma-1', to: 'Coordinator-1', content: 'Architecture review complete — no blockers', time: '5m ago', type: 'status-update' as const },
    { from: 'Delta-1', to: 'Coordinator-1', content: '⚠ Security scan found 1 medium vuln in Beta-1', time: '8m ago', type: 'alert' as const },
    { from: 'Epsilon-1', to: 'Beta-1', content: 'Code review: PR #234 approved with minor comments', time: '12m ago', type: 'status-update' as const },
    { from: 'Alpha-1', to: 'Coordinator-1', content: 'Research complete: 3 actionable insights found', time: '16m ago', type: 'result' as const },
    { from: 'Coordinator-1', to: 'Epsilon-1', content: 'Quality check: run regression suite on auth module', time: '20m ago', type: 'task-assign' as const },
  ];

  const typeStyles = {
    'task-assign': 'border-blue-500/20 bg-blue-500/5',
    'status-update': 'border-emerald-500/20 bg-emerald-500/5',
    'alert': 'border-red-500/20 bg-red-500/5',
    'result': 'border-purple-500/20 bg-purple-500/5',
  };

  const typeLabels = {
    'task-assign': 'Task',
    'status-update': 'Update',
    'alert': 'Alert',
    'result': 'Result',
  };

  return (
    <div className="glass rounded-xl p-4 sm:p-5">
      <div className="flex items-center justify-between mb-4">
        <h3 className="font-semibold text-white text-sm sm:text-base">Messaging Flow</h3>
        <span className="text-xs text-slate-500">{recentMessages.length} recent messages</span>
      </div>
      <div className="space-y-2 max-h-64 overflow-y-auto scrollbar-thin">
        {recentMessages.map((msg, i) => (
          <div key={i} className={`flex items-start gap-3 p-2.5 rounded-lg border ${typeStyles[msg.type]}`}>
            <div className="flex flex-col items-center gap-0.5 shrink-0 w-20 min-w-0">
              <span className="text-[10px] font-medium text-white truncate max-w-full">{msg.from}</span>
              <svg className="w-3 h-3 text-slate-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                <path strokeLinecap="round" strokeLinejoin="round" d="M19 14l-7 7m0 0l-7-7m7 7V3" />
              </svg>
              <span className="text-[10px] font-medium text-white truncate max-w-full">{msg.to}</span>
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-0.5">
                <span className={`text-[10px] px-1.5 py-0.5 rounded ${
                  msg.type === 'task-assign' ? 'bg-blue-500/15 text-blue-300' :
                  msg.type === 'status-update' ? 'bg-emerald-500/15 text-emerald-300' :
                  msg.type === 'alert' ? 'bg-red-500/15 text-red-300' :
                  'bg-purple-500/15 text-purple-300'
                }`}>{typeLabels[msg.type]}</span>
                <span className="text-[10px] text-slate-500">{msg.time}</span>
              </div>
              <div className="text-xs text-slate-300 truncate">{msg.content}</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// =============================================================================
// Main Swarm Page
// =============================================================================

const DEFAULT_SWARM: SwarmTopology = {
  type: 'hierarchical-mesh',
  description: '6-agent swarm with hierarchical coordinator and mesh peer-to-peer within domains',
  nodes: [
    {
      id: 'coord-1', name: 'Coordinator-1', role: 'Master Coordinator', status: 'online',
      connections: ['alpha-1', 'beta-1', 'gamma-1', 'delta-1', 'epsilon-1'],
      metrics: { tasksCompleted: 47, tasksAssigned: 89, avgLatency: 0.8, tokensUsed: 245000 },
      domain: 'coordination',
    },
    {
      id: 'alpha-1', name: 'Alpha-1', role: 'Research Analyst', status: 'online',
      connections: ['coord-1', 'gamma-1'],
      metrics: { tasksCompleted: 128, tasksAssigned: 145, avgLatency: 1.2, tokensUsed: 890000 },
      domain: 'research',
    },
    {
      id: 'beta-1', name: 'Beta-1', role: 'Development Agent', status: 'busy',
      connections: ['coord-1', 'epsilon-1', 'gamma-1'],
      metrics: { tasksCompleted: 231, tasksAssigned: 267, avgLatency: 2.1, tokensUsed: 1450000 },
      domain: 'engineering',
    },
    {
      id: 'gamma-1', name: 'Gamma-1', role: 'System Architect', status: 'online',
      connections: ['coord-1', 'alpha-1', 'beta-1', 'delta-1'],
      metrics: { tasksCompleted: 89, tasksAssigned: 102, avgLatency: 1.5, tokensUsed: 567000 },
      domain: 'engineering',
    },
    {
      id: 'delta-1', name: 'Delta-1', role: 'Security Auditor', status: 'error',
      connections: ['coord-1', 'gamma-1'],
      metrics: { tasksCompleted: 12, tasksAssigned: 18, avgLatency: 3.8, tokensUsed: 98000 },
      domain: 'security',
    },
    {
      id: 'epsilon-1', name: 'Epsilon-1', role: 'Quality Engineer', status: 'online',
      connections: ['coord-1', 'beta-1'],
      metrics: { tasksCompleted: 156, tasksAssigned: 178, avgLatency: 1.1, tokensUsed: 723000 },
      domain: 'quality',
    },
  ],
};

export default function SwarmPage() {
  const health = useSystemHealthLive();
  const { alerts: liveAlerts } = useLiveAlerts();
  const { status } = useSystemStatus(5000);

  // Build the topology from the real agent registry when the orchestrator is up.
  const defs = (status.agentDefinitions ?? {}) as Record<string, Record<string, unknown>>;
  const realNodes: SwarmNode[] = (status.agents ?? []).map((a, i) => {
    const st = a as Record<string, any>;
    const def = defs[st.id] ?? {};
    const raw = String(st.status ?? 'idle').toLowerCase();
    const nodeStatus: SwarmNode['status'] =
      raw === 'busy' ? 'busy' : raw === 'error' ? 'error' : raw === 'offline' ? 'offline' : 'online';
    const m = st.metrics ?? {};
    return {
      id: String(st.id ?? `agent-${i}`),
      name: String(def.name ?? st.id ?? `Agent-${i}`),
      role: String(def.role ?? 'Agent'),
      status: nodeStatus,
      connections: [],
      metrics: {
        tasksCompleted: Number(m.tasksCompleted ?? 0),
        tasksAssigned: Number(m.tasksCompleted ?? 0) + Number(m.tasksFailed ?? 0),
        avgLatency: Number(m.averageLatency ?? 0) / 1000,
        tokensUsed: Number(m.tokensUsed ?? 0),
      },
      domain: String(def.domain ?? 'general'),
    };
  });

  const swarm: SwarmTopology = realNodes.length > 0
    ? {
        type: (String(status.swarm?.topology ?? 'hierarchical-mesh') as SwarmTopology['type']) || 'hierarchical-mesh',
        description: `${realNodes.length} agents registered in the orchestrator`,
        nodes: realNodes,
      }
    : DEFAULT_SWARM;

  // Real latency trend accumulated from live status samples.
  const [latencyTrend, setLatencyTrend] = useState<{ label: string; value: number }[]>([]);
  useEffect(() => {
    if (!status.online) return;
    const label = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const raw = status.metrics?.avgLatency ?? 0;
    const value = +(raw > 100 ? raw / 1000 : raw).toFixed(2);
    setLatencyTrend((prev) => [...prev.slice(-11), { label, value }]);
  }, [status.updatedAt, status.online, status.metrics?.avgLatency]);

  const onlineAgents = swarm.nodes.filter(n => n.status === 'online' || n.status === 'busy').length;
  const totalTasks = swarm.nodes.reduce((s, n) => s + n.metrics.tasksCompleted, 0);
  const totalTokens = swarm.nodes.reduce((s, n) => s + n.metrics.tokensUsed, 0);
  const avgLatency = swarm.nodes.length > 0 ? swarm.nodes.reduce((s, n) => s + n.metrics.avgLatency, 0) / swarm.nodes.length : 0;
  const errorAgents = swarm.nodes.filter(n => n.status === 'error').length;
  const usingRealAgents = realNodes.length > 0;

  const taskDistribution = swarm.nodes.map((n) => ({ label: n.name, value: n.metrics.tasksCompleted }));

  const timelineTasks = (status.tasks ?? []).slice(0, 6).map((t, i) => {
    const rec = t as Record<string, unknown>;
    const rawStatus = String(rec.status ?? 'queued').toLowerCase();
    const taskStatus: 'completed' | 'running' | 'queued' | 'failed' =
      rawStatus.includes('complete') ? 'completed'
      : rawStatus.includes('run') || rawStatus.includes('progress') || rawStatus.includes('assign') ? 'running'
      : rawStatus.includes('fail') || rawStatus.includes('error') ? 'failed'
      : 'queued';
    return {
      id: String(rec.id ?? `task-${i}`),
      title: String(rec.title ?? rec.type ?? 'Task'),
      description: String(rec.description ?? ''),
      status: taskStatus,
      timestamp: String(rec.updatedAt ?? rec.createdAt ?? ''),
      agent: String((rec.assignedAgent as string) ?? 'unassigned'),
    };
  });

  return (
    <div className="space-y-5 sm:space-y-6 lg:space-y-8 stagger-children">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3 mb-1">
            <h2 className="text-xl sm:text-2xl font-bold text-white">
              Swarm Visualization
            </h2>
            <HeaderBadge label="live topology" variant="blue" />
            <span className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-slate-800/40 border border-slate-700/20">
              <span className={`w-1.5 h-1.5 rounded-full animate-pulse shadow-lg ${usingRealAgents ? 'bg-emerald-400 shadow-emerald-400/30' : 'bg-slate-500 shadow-slate-500/20'}`} />
              <span className="text-[10px] text-slate-400">{onlineAgents}/{swarm.nodes.length} online</span>
            </span>
          </div>
          <p className="text-slate-400 text-xs sm:text-sm">
            {swarm.type.replace('-', ' ')} topology · {swarm.description}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[10px] sm:text-xs px-3 py-1.5 rounded-full bg-blue-500/10 text-blue-300 font-mono">
            agents: {swarm.nodes.length}
          </span>
          <span className="text-[10px] sm:text-xs px-3 py-1.5 rounded-full bg-emerald-500/10 text-emerald-300 font-mono">
            uptime: 12h 34m
          </span>
        </div>
      </div>

      {/* Alerts */}
      <AlertsBar initialAlerts={liveAlerts.slice(0, 3)} />

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4 lg:gap-5">
        <KpiCard label="Swarm Agents" value={swarm.nodes.length} color="blue"
          icon={<svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857" /></svg>}
          subtitle={`${onlineAgents} online`} />
        <KpiCard label="Total Tasks" value={totalTasks} color="emerald"
          icon={<svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" /></svg>} />
        <KpiCard label="Avg Latency" value={`${avgLatency.toFixed(1)}s`} color="amber"
          icon={<svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>} />
        <KpiCard label="Total Tokens" value={`${(totalTokens / 1000000).toFixed(1)}M`} color="purple"
          icon={<svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" /></svg>} />
        <KpiCard label="Errors" value={errorAgents} color="rose"
          icon={<svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L4.082 16.5c-.77.833.192 2.5 1.732 2.5z" /></svg>} />
      </div>

      {/* Topology Graph + Side Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 lg:gap-5">
        <div className="lg:col-span-2">
          <TopologyGraph topology={swarm} />
        </div>
        <div className="lg:col-span-1">
          <AgentStatusCards agents={swarm.nodes} />
        </div>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 lg:gap-5">
        <MetricChart
          title="Task Distribution"
          data={taskDistribution}
          color="#22c55e"
          gradientFrom="rgba(34,197,94,0.25)"
          gradientTo="rgba(34,197,94,0)"
          height={160}
        />
        <MetricChart
          title="Latency Trend (live samples)"
          data={latencyTrend}
          color="#3b82f6"
          gradientFrom="rgba(59,130,246,0.25)"
          gradientTo="rgba(59,130,246,0)"
          height={160}
        />
      </div>

      {/* Message Flow + System Health */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 lg:gap-5">
        <div className="lg:col-span-2">
          <MessageFlow agents={swarm.nodes} />
        </div>
        <div>
          <SystemHealthCard metrics={health.metrics} />
        </div>
      </div>

      {/* Task Queue */}
      {timelineTasks.length > 0 ? (
        <TaskTimeline tasks={timelineTasks} />
      ) : (
        <div className="rounded-2xl border border-slate-700/30 bg-slate-900/40 p-6 text-center text-xs text-slate-500">
          No tasks recorded yet. Submit work to the orchestrator to populate the queue.
        </div>
      )}

      {/* Footer */}
      <Footer
        page="Swarm"
        statusDot={errorAgents > 0 ? 'error' : 'online'}
        statusText={errorAgents > 0 ? `${errorAgents} agent(s) in error` : `${swarm.type.replace('-', ' ')} topology healthy`}
        stats={[
          { label: 'Agents', value: `${onlineAgents}/${swarm.nodes.length}`, color: 'text-blue-400' },
          { label: 'Tasks', value: String(totalTasks), color: 'text-emerald-400' },
          { label: 'Latency', value: `${avgLatency.toFixed(1)}s`, color: 'text-amber-400' },
          { label: 'Tokens', value: `${(totalTokens / 1000000).toFixed(1)}M`, color: 'text-purple-400' },
        ]}
        actions={[
          { label: 'Refresh', variant: 'ghost', onClick: () => window.location.reload() },
        ]}
      />
    </div>
  );
}
