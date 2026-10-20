'use client';

import React from 'react';
import { useParams } from 'next/navigation';
import {
  PageTransition,
  KpiCard,
  TaskTimeline,
  CostBreakdown,
  DEFAULT_COST_BY_AGENT,
  DEFAULT_AGENTS,
} from '@optimus/ui';
import type { AgentRow } from '@optimus/ui';

const gradientSet = [
  'from-blue-500 to-purple-600',
  'from-emerald-500 to-teal-600',
  'from-amber-500 to-orange-600',
  'from-rose-500 to-pink-600',
  'from-cyan-500 to-blue-600',
];

function getInitials(name: string): string {
  return name.split(/[\s-]+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
}

function getCapabilities(role: string): string[] {
  const map: Record<string, string[]> = {
    Research: ['search', 'analyze', 'research', 'dispatch'],
    Analysis: ['analyze', 'consensus', 'research', 'audit'],
    'Code Gen': ['code-gen', 'review', 'test', 'design'],
    'Data Extract': ['search', 'analyze', 'audit', 'dispatch'],
    Verification: ['audit', 'review', 'test', 'consensus'],
    Reasoning: ['analyze', 'consensus', 'research', 'design'],
  };
  return map[role] ?? ['search', 'analyze', 'dispatch'];
}

export default function AgentDetailPage() {
  const params = useParams();
  const agentId = params.id as string;
  const agent = DEFAULT_AGENTS.find((a) => a.id === agentId);
  const allCapabilities = [
    'dispatch', 'consensus', 'search', 'analyze', 'code-gen',
    'review', 'test', 'audit', 'design', 'research',
  ];

  if (!agent) {
    return (
      <PageTransition>
        <div className="text-center py-20">
          <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-slate-800 flex items-center justify-center text-3xl text-slate-600">◉</div>
          <h2 className="text-xl font-bold text-white mb-2">Agent Not Found</h2>
          <p className="text-slate-400 text-sm mb-6">Agent with ID &quot;{agentId}&quot; does not exist.</p>
          <a href="/agents" className="px-5 py-2.5 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-500 transition-colors inline-block">
            ← Back to Agents
          </a>
        </div>
      </PageTransition>
    );
  }

  const agentIndex = DEFAULT_AGENTS.indexOf(agent);
  const gradient = gradientSet[agentIndex % gradientSet.length];
  const initials = getInitials(agent.name);
  const capabilities = getCapabilities(agent.role);
  const email = `${agent.name.toLowerCase().replace(/[^a-z0-9]/g, '-')}@mimo.ai`;

  const statusColor = agent.status === 'online' ? 'text-emerald-400' :
    agent.status === 'busy' ? 'text-amber-400' :
    agent.status === 'error' ? 'text-red-400' : 'text-slate-400';

  const statusDot = agent.status === 'online' ? 'bg-emerald-400' :
    agent.status === 'busy' ? 'bg-amber-400' :
    agent.status === 'error' ? 'bg-red-400' : 'bg-slate-500';

  return (
    <PageTransition>
      {/* Header */}
      <div className="flex items-center justify-between mb-8">
        <div className="flex items-center gap-4">
          <a href="/agents" className="p-2 rounded-lg hover:bg-slate-700/30 text-slate-400 hover:text-slate-200 transition-colors">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </a>
          <div className={`w-14 h-14 rounded-full bg-gradient-to-br ${gradient} flex items-center justify-center text-xl font-bold text-white shadow-lg`}>
            {initials}
          </div>
          <div>
            <div className="flex items-center gap-3">
              <h2 className="text-2xl font-bold text-white">{agent.name}</h2>
              <span className={`flex items-center gap-1.5 text-sm ${statusColor}`}>
                <span className={`w-2 h-2 rounded-full ${statusDot} animate-pulse`} />
                <span className="capitalize">{agent.status}</span>
              </span>
            </div>
            <p className="text-slate-400 text-sm">{agent.role} · {email}</p>
          </div>
        </div>
        <div className="flex gap-2">
          <button className="px-4 py-2 rounded-lg bg-slate-700/30 text-slate-300 text-sm font-medium hover:bg-slate-700/50 transition-colors cursor-pointer">
            Edit Config
          </button>
          <button className="px-4 py-2 rounded-lg bg-gradient-to-r from-blue-600 to-blue-500 text-white text-sm font-medium hover:from-blue-500 hover:to-blue-400 transition-all shadow-lg shadow-blue-500/20 cursor-pointer">
            Assign Task
          </button>
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 mb-8">
        <KpiCard title="Tasks Completed" value={agent.tasksCompleted} icon="✓" color="emerald" subtitle={`${agent.tasksFailed} failed`} />
        <KpiCard title="Uptime" value={6} icon="◉" color="blue" subtitle="Since last restart" />
        <KpiCard title="Success Rate" value={94} unit="%" icon="◆" color="purple" trend={{ value: 8, positive: true }} subtitle="Last 100 tasks" />
        <KpiCard title="Avg Latency" value={Math.round(agent.avgLatency * 10) / 10} unit="s" icon="◉" color="amber" subtitle="Response time" />
      </div>

      {/* Main grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-8">
        {/* Agent Info Card */}
        <div className="rounded-2xl bg-slate-900/60 backdrop-blur-xl border border-slate-700/30 p-5">
          <h3 className="font-semibold text-white mb-4">Agent Details</h3>
          <div className="space-y-3">
            <InfoRow label="ID" value={agent.id} />
            <InfoRow label="Model" value={agent.model || 'claude-sonnet-4'} color="text-blue-300" />
            <InfoRow label="Provider" value={agent.provider || 'Anthropic'} color="text-purple-300" />
            <InfoRow label="Domain" value={agent.role.toLowerCase()} />
            <InfoRow label="Cost This Month" value="$4.10" color="text-emerald-400" />
          </div>

          <div className="mt-5 pt-4 border-t border-slate-700/30">
            <span className="text-xs text-slate-400 block mb-2 font-medium">Capabilities</span>
            <div className="flex gap-1.5 flex-wrap">
              {allCapabilities.map((cap) => {
                const enabled = capabilities.includes(cap);
                return (
                  <span key={cap}
                    className={`px-2.5 py-1 rounded text-xs capitalize ${
                      enabled ? 'bg-blue-500/10 text-blue-300' : 'bg-slate-700/20 text-slate-500'
                    }`}>
                    {cap}
                  </span>
                );
              })}
            </div>
          </div>

          {/* Quick actions */}
          <div className="mt-5 pt-4 border-t border-slate-700/30 space-y-2">
            <ActionButton label="Restart Agent" color="text-amber-300" icon="↻" />
            <ActionButton label="View Logs" color="text-blue-300" icon="▤" />
            <ActionButton label="Disable Agent" color="text-red-300" icon="✕" />
          </div>
        </div>

        {/* Task Timeline */}
        <div className="lg:col-span-2">
          <TaskTimeline
            tasks={[
              { id: 't1', title: 'Code Review PR #234', description: 'Reviewed 12 files — 3 suggestions', status: 'completed', timestamp: '3m ago', agent: agent.name },
              { id: 't2', title: 'Performance Analysis', description: 'Running benchmark suite', status: 'running', timestamp: '8m ago', agent: agent.name },
              { id: 't3', title: 'Deploy Microservice', description: 'Failed — retry queued', status: 'failed', timestamp: '14m ago', agent: agent.name },
              { id: 't4', title: 'API Documentation', description: 'Completed — 85% coverage', status: 'completed', timestamp: '22m ago', agent: agent.name },
              { id: 't5', title: 'Dependency Audit', description: 'All dependencies up to date', status: 'completed', timestamp: '35m ago', agent: agent.name },
              { id: 't6', title: 'Security Scan', description: 'Queued for nightly run', status: 'queued', timestamp: '45m ago', agent: agent.name },
            ]}
          />
        </div>
      </div>

      {/* Cost Breakdown */}
      <CostBreakdown title={`${agent.name} — Cost Breakdown`} items={DEFAULT_COST_BY_AGENT.slice(0, 3)} />
    </PageTransition>
  );
}

function InfoRow({ label, value, color = 'text-white' }: { label: string; value: string; color?: string }) {
  return (
    <div className="flex justify-between items-center">
      <span className="text-xs text-slate-400">{label}</span>
      <span className={`text-sm font-mono ${color}`}>{value}</span>
    </div>
  );
}

function ActionButton({ label, color, icon }: { label: string; color: string; icon: string }) {
  return (
    <button className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm hover:bg-slate-700/20 transition-colors cursor-pointer ${color}`}>
      <span className="text-base">{icon}</span>
      {label}
    </button>
  );
}
