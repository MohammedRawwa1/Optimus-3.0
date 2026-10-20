'use client';

import React, { useEffect, useState } from 'react';
import {
  KpiCard, MetricChart,
  CostBreakdown, AlertList, TaskTimeline,
  SystemHealthCard, useSystemHealthLive, LiveMetricsGrid,
  Footer, AlertsBar, useLiveAlerts, HeaderBadge,
  useSystemStatus,
} from '@optimus/ui';

function toSeconds(value: number): number {
  if (!value) return 0;
  return +(value > 100 ? value / 1000 : value).toFixed(2);
}

const COST_COLORS = ['#8b5cf6', '#a78bfa', '#3b82f6', '#10b981', '#f59e0b', '#ef4444'];

export default function MetricsPage() {
  const [range] = useState('24H');
  const health = useSystemHealthLive();
  const { alerts: liveAlerts } = useLiveAlerts();
  const { status } = useSystemStatus(5000);

  // Real time series accumulated from live status samples.
  const [latencyData, setLatencyData] = useState<{ label: string; value: number }[]>([]);
  const [throughputData, setThroughputData] = useState<{ label: string; value: number; secondary: number }[]>([]);

  useEffect(() => {
    if (!status.online) return;
    const label = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const latency = toSeconds(status.metrics?.avgLatency ?? 0);
    const throughput = status.metrics?.totalRequests ?? 0;
    const busy = status.swarm?.agents.busy ?? 0;
    setLatencyData((prev) => [...prev.slice(-11), { label, value: latency }]);
    setThroughputData((prev) => [...prev.slice(-11), { label, value: throughput, secondary: busy }]);
  }, [status.updatedAt, status.online, status.metrics?.avgLatency, status.metrics?.totalRequests, status.swarm?.agents.busy]);

  const criticalAlerts = liveAlerts.filter((a) => a.severity === 'critical' || a.severity === 'warning');

  const onlineAgentsVal = status.swarm?.agents.online ?? health.metrics.find(m => m.label === 'Agents Online')?.value ?? 0;
  const cpuVal = health.metrics.find(m => m.label === 'CPU')?.value ?? 0;
  const memoryVal = health.metrics.find(m => m.label === 'Memory')?.value ?? 0;
  const errorRateVal = health.metrics.find(m => m.label === 'Error Rate')?.value ?? 0;

  const totalRequests = status.metrics?.totalRequests ?? 0;
  const successRate = status.metrics?.successRate ?? 0;
  const avgLatency = toSeconds(status.metrics?.avgLatency ?? 0);
  const totalCost = status.metrics?.totalCost ?? 0;

  // Cost by model from the orchestrator when available, else empty.
  const costItems = (status.metrics?.costBreakdown ?? [])
    .map((c, i) => {
      const rec = c as Record<string, unknown>;
      const value = Number(rec.cost ?? rec.value ?? 0);
      return {
        label: String(rec.category ?? rec.label ?? rec.model ?? `item-${i}`),
        value,
        color: COST_COLORS[i % COST_COLORS.length],
      };
    })
    .filter((c) => c.value > 0);

  // Recent tasks from the orchestrator.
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

  const alertItems = [
    ...(status.metrics?.alerts ?? []).slice(0, 5).map((a, i) => {
      const rec = a as Record<string, unknown>;
      return {
        id: String(rec.id ?? `alert-${i}`),
        severity: (String(rec.severity ?? 'warning').toLowerCase() === 'critical' ? 'critical' : 'warning') as 'critical' | 'warning',
        title: String(rec.title ?? rec.message ?? 'Alert'),
        message: String(rec.message ?? ''),
        timestamp: String(rec.timestamp ?? ''),
      };
    }),
    ...criticalAlerts.slice(0, 3).map((a) => ({
      id: a.id,
      severity: a.severity as 'warning' | 'critical',
      title: a.title,
      message: a.message,
      timestamp: a.timestamp,
    })),
  ];

  return (
    <div className="space-y-5 sm:space-y-6 lg:space-y-8 stagger-children">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3 mb-1">
            <h2 className="text-xl sm:text-2xl font-bold text-white">Metrics & Monitoring</h2>
            <HeaderBadge label={status.online ? 'live' : 'offline'} variant={status.online ? 'emerald' : 'red'} />
          </div>
          <p className="text-slate-400 text-xs sm:text-sm">
            System-wide performance, cost, and health metrics — updated in real-time
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[10px] sm:text-xs text-slate-500 font-mono">
            {new Date().toLocaleString()}
          </span>
          <span className="text-[10px] sm:text-xs px-2 py-1 rounded bg-slate-800 text-slate-400 font-mono">
            {range}
          </span>
        </div>
      </div>

      {/* Alerts */}
      <AlertsBar initialAlerts={criticalAlerts.length > 0 ? criticalAlerts : undefined} />

      {/* KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
        <KpiCard label="Total Requests" value={totalRequests} color="blue"
          icon={<svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" /></svg>} />
        <KpiCard label="Success Rate" value={`${successRate.toFixed(1)}%`} color="emerald"
          icon={<svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>} />
        <KpiCard label="Avg Latency" value={`${avgLatency}s`} color="amber"
          icon={<svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>} />
        <KpiCard label="Total Cost" value={`$${totalCost.toFixed(2)}`} color="purple"
          icon={<svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>} />
        <KpiCard label="Active Alerts" value={criticalAlerts.length} color="rose"
          icon={<svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L4.082 16.5c-.77.833.192 2.5 1.732 2.5z" /></svg>} />
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 lg:gap-5">
        <MetricChart
          title="Response Latency (s)"
          data={latencyData}
          color="#f59e0b"
          gradientFrom="rgba(251,191,36,0.25)"
          gradientTo="rgba(251,191,36,0)"
          height={160}
        />
        <MetricChart
          title="Throughput (requests)"
          data={throughputData}
          gradientFrom="rgba(139,92,246,0.25)"
          gradientTo="rgba(139,92,246,0)"
          height={160}
        />
      </div>

      {/* System Health + Real-time Metrics */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-4 lg:gap-5">
        <SystemHealthCard metrics={health.metrics} />
        <div className="lg:col-span-3">
          <LiveMetricsGrid />
        </div>
      </div>

      {/* Cost + Alerts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 lg:gap-5">
        <CostBreakdown
          title="Cost by Model"
          items={costItems.length > 0 ? costItems : [{ label: 'No cost recorded', value: 0, color: '#334155' }]}
        />
        <AlertList alerts={alertItems} />
      </div>

      {/* Recent Activity */}
      {timelineTasks.length > 0 ? (
        <TaskTimeline tasks={timelineTasks} />
      ) : (
        <div className="rounded-2xl border border-slate-700/30 bg-slate-900/40 p-6 text-center text-xs text-slate-500">
          No tasks recorded yet. Submit work to the orchestrator to populate this timeline.
        </div>
      )}

      {/* Footer */}
      <Footer
        page="Metrics"
        statusDot={status.online ? 'online' : 'offline'}
        statusText={status.online ? 'System healthy' : 'Orchestrator offline'}
        stats={[
          { label: 'Agents', value: `${onlineAgentsVal} online`, color: 'text-emerald-400' },
          { label: 'CPU', value: `${cpuVal}%`, color: 'text-blue-400' },
          { label: 'Memory', value: `${memoryVal}%`, color: 'text-amber-400' },
          { label: 'Error Rate', value: `${errorRateVal}%`, color: errorRateVal > 2 ? 'text-red-400' : 'text-slate-500' },
        ]}
        actions={[
          { label: 'Export', variant: 'ghost', onClick: () => {} },
        ]}
      />
    </div>
  );
}
