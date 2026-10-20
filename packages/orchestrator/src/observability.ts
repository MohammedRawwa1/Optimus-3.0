/**
 * Observability & Monitoring — Agent performance tracing and metrics
 *
 * Adapted from ruflo-main agent-performance-monitor, agent-performance-analyzer,
 * and agent-performance-benchmarker patterns.
 *
 * Provides real-time metrics collection, distributed tracing, and
 * performance analysis for the agent framework.
 */

import { AgentId, TaskId, EventBus, globalEventBus } from '@optimus/core';

// =============================================================================
// Types
// =============================================================================

export interface MetricPoint {
  name: string;
  value: number;
  tags: Record<string, string>;
  timestamp: number;
}

export interface TraceSpan {
  id: string;
  parentId?: string;
  name: string;
  type: 'task' | 'skill' | 'workflow' | 'llm-call' | 'tool-call' | 'agent-action';
  startTime: number;
  endTime?: number;
  duration?: number;
  status: 'ok' | 'error' | 'pending';
  metadata: Record<string, unknown>;
  children: TraceSpan[];
}

export interface AgentMetricsSnapshot {
  agentId: AgentId;
  tasksCompleted: number;
  tasksFailed: number;
  averageLatency: number;
  totalExecutionTime: number;
  successRate: number;
  lastActivity: string;
}

export interface SystemHealth {
  status: 'healthy' | 'degraded' | 'unhealthy';
  activeAgents: number;
  queuedTasks: number;
  memoryUsage: number;
  averageResponseTime: number;
  errorsLastMinute: number;
  uptime: number;
}

// =============================================================================
// Metrics Collector
// =============================================================================

export class MetricsCollector {
  private metrics: MetricPoint[] = [];
  private maxMetrics: number;
  private startTime: number;

  constructor(maxMetrics = 10000) {
    this.maxMetrics = maxMetrics;
    this.startTime = Date.now();
  }

  record(name: string, value: number, tags?: Record<string, string>): void {
    this.metrics.push({
      name,
      value,
      tags: tags || {},
      timestamp: Date.now(),
    });

    if (this.metrics.length > this.maxMetrics) {
      this.metrics.splice(0, Math.floor(this.maxMetrics / 10));
    }
  }

  query(name: string, duration?: number): MetricPoint[] {
    const cutoff = duration ? Date.now() - duration : 0;
    return this.metrics.filter((m) => m.name === name && m.timestamp >= cutoff);
  }

  getStats(name: string, duration?: number): { avg: number; min: number; max: number; count: number } {
    const points = this.query(name, duration);
    if (points.length === 0) return { avg: 0, min: 0, max: 0, count: 0 };

    const values = points.map((p) => p.value);
    return {
      avg: values.reduce((a, b) => a + b, 0) / values.length,
      min: Math.min(...values),
      max: Math.max(...values),
      count: values.length,
    };
  }

  getUptime(): number {
    return Date.now() - this.startTime;
  }

  reset(): void {
    this.metrics = [];
    this.startTime = Date.now();
  }
}

// =============================================================================
// Trace Collector
// =============================================================================

export class TraceCollector {
  private traces: Map<string, TraceSpan> = new Map();
  private maxTraces: number;

  constructor(maxTraces = 500) {
    this.maxTraces = maxTraces;
  }

  startSpan(name: string, type: TraceSpan['type'], parentId?: string, metadata?: Record<string, unknown>): string {
    const id = `span-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    const span: TraceSpan = {
      id,
      parentId,
      name,
      type,
      startTime: Date.now(),
      status: 'pending',
      metadata: metadata || {},
      children: [],
    };

    this.traces.set(id, span);

    // Attach to parent if exists
    if (parentId) {
      const parent = this.traces.get(parentId);
      if (parent) {
        parent.children.push(span);
      }
    }

    return id;
  }

  endSpan(spanId: string, status: 'ok' | 'error' = 'ok', metadata?: Record<string, unknown>): void {
    const span = this.traces.get(spanId);
    if (!span) return;

    span.endTime = Date.now();
    span.duration = span.endTime - span.startTime;
    span.status = status;
    if (metadata) Object.assign(span.metadata, metadata);
  }

  getTrace(spanId: string): TraceSpan | undefined {
    return this.traces.get(spanId);
  }

  getRecentTraces(limit = 20): TraceSpan[] {
    return Array.from(this.traces.values())
      .filter((t) => !t.parentId) // Only root spans
      .sort((a, b) => b.startTime - a.startTime)
      .slice(0, limit);
  }

  getTracesByType(type: TraceSpan['type']): TraceSpan[] {
    return Array.from(this.traces.values())
      .filter((t) => t.type === type && !t.parentId)
      .sort((a, b) => b.startTime - a.startTime)
      .slice(0, 20);
  }

  getAverageDuration(type?: TraceSpan['type']): number {
    const spans = Array.from(this.traces.values()).filter(
      (t) => t.duration !== undefined && (!type || t.type === type)
    );
    if (spans.length === 0) return 0;
    return spans.reduce((acc, s) => acc + (s.duration || 0), 0) / spans.length;
  }

  pruneOlderThan(ms: number): number {
    const cutoff = Date.now() - ms;
    let count = 0;
    for (const [id, span] of this.traces) {
      if (span.startTime < cutoff) {
        this.traces.delete(id);
        count++;
      }
    }
    return count;
  }
}

// =============================================================================
// System Monitor
// =============================================================================

export class SystemMonitor {
  private metricsCollector: MetricsCollector;
  private traceCollector: TraceCollector;
  private errorWindow: number[] = [];
  private lastHealthCheck: number;

  constructor(metrics?: MetricsCollector, traces?: TraceCollector) {
    this.metricsCollector = metrics || new MetricsCollector();
    this.traceCollector = traces || new TraceCollector();
    this.lastHealthCheck = Date.now();
  }

  getMetricsCollector(): MetricsCollector {
    return this.metricsCollector;
  }

  getTraceCollector(): TraceCollector {
    return this.traceCollector;
  }

  recordError(): void {
    this.errorWindow.push(Date.now());
    // Keep only errors from last 60 seconds
    const cutoff = Date.now() - 60000;
    this.errorWindow = this.errorWindow.filter((t) => t >= cutoff);
  }

  /** Record LLM call metrics */
  recordLLMCall(provider: string, model: string, duration: number, tokens: number, success: boolean): void {
    this.metricsCollector.record('llm.duration', duration, { provider, model, success: String(success) });
    this.metricsCollector.record('llm.tokens', tokens, { provider, model });
    if (!success) this.recordError();
  }

  /** Record task metrics */
  recordTaskCompletion(type: string, duration: number, success: boolean): void {
    this.metricsCollector.record('task.duration', duration, { type, success: String(success) });
    this.metricsCollector.record('task.count', 1, { type, success: String(success) });
    if (!success) this.recordError();
  }

  /** Record agent action */
  recordAgentAction(agentId: string, action: string, duration: number): void {
    this.metricsCollector.record('agent.action.duration', duration, { agentId, action });
  }

  /** Get system health status */
  getHealth(): SystemHealth {
    const errorsLastMinute = this.errorWindow.length;
    let status: SystemHealth['status'] = 'healthy';

    if (errorsLastMinute > 10) status = 'unhealthy';
    else if (errorsLastMinute > 5) status = 'degraded';

    return {
      status,
      activeAgents: 0, // Set externally
      queuedTasks: 0,
      memoryUsage: process.memoryUsage().heapUsed / 1024 / 1024,
      averageResponseTime: this.metricsCollector.getStats('llm.duration', 300000).avg,
      errorsLastMinute,
      uptime: this.metricsCollector.getUptime(),
    };
  }

  /** Get agent metrics snapshot */
  getAgentMetrics(agentId: AgentId, completed: number, failed: number, totalTime: number): AgentMetricsSnapshot {
    return {
      agentId,
      tasksCompleted: completed,
      tasksFailed: failed,
      averageLatency: completed > 0 ? totalTime / completed : 0,
      totalExecutionTime: totalTime,
      successRate: completed + failed > 0 ? completed / (completed + failed) : 1,
      lastActivity: new Date().toISOString(),
    };
  }

  /** Get a comprehensive performance report */
  getPerformanceReport(): Record<string, unknown> {
    return {
      uptime: this.metricsCollector.getUptime(),
      health: this.getHealth(),
      llmStats: {
        duration: this.metricsCollector.getStats('llm.duration', 3600000),
        tokens: this.metricsCollector.getStats('llm.tokens', 3600000),
      },
      taskStats: {
        duration: this.metricsCollector.getStats('task.duration', 3600000),
        count: this.metricsCollector.getStats('task.count', 3600000),
      },
      recentTraces: this.traceCollector.getRecentTraces(5),
      averageTraceDuration: this.traceCollector.getAverageDuration(),
    };
  }
}

// =============================================================================
// Factory
// =============================================================================

export function createSystemMonitor(): SystemMonitor {
  return new SystemMonitor();
}

export function createMetricsCollector(maxMetrics?: number): MetricsCollector {
  return new MetricsCollector(maxMetrics);
}

export function createTraceCollector(maxTraces?: number): TraceCollector {
  return new TraceCollector(maxTraces);
}
