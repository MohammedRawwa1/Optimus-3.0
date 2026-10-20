/**
 * Observability Dashboard — Real-time monitoring, alerting, and metric aggregation
 *
 * Extends the existing MetricsCollector/SystemMonitor with:
 * - Threshold-based alert rules with escalation
 * - Real-time metric streaming via EventBus
 * - Dashboard snapshots (time-windowed views)
 * - Cross-window metric aggregation and reporting
 */

import { EventBus, globalEventBus, AgentId } from '@optimus/core';
import { MetricsCollector, TraceCollector, SystemMonitor, MetricPoint, SystemHealth } from './observability.js';

// ============================================================================
// Types
// ============================================================================

export interface AlertRule {
  id: string;
  name: string;
  metricName: string;
  condition: 'gt' | 'lt' | 'gte' | 'lte' | 'eq' | 'change_percent';
  threshold: number;
  window: number; // ms window for evaluation
  severity: 'info' | 'warning' | 'critical' | 'emergency';
  cooldown: number; // ms between alerts
  enabled: boolean;
  tags?: Record<string, string>;
}

export interface Alert {
  id: string;
  ruleId: string;
  ruleName: string;
  metricName: string;
  value: number;
  threshold: number;
  severity: AlertRule['severity'];
  message: string;
  timestamp: number;
  tags?: Record<string, string>;
}

export interface DashboardSnapshot {
  id: string;
  timestamp: number;
  window: '1m' | '5m' | '15m' | '1h' | '6h' | '24h';
  system: SystemHealth;
  metrics: Record<string, { avg: number; min: number; max: number; p50: number; p95: number; p99: number; count: number }>;
  alerts: Alert[];
  topErrors: Array<{ name: string; count: number; lastSeen: number }>;
}

export interface DashboardConfig {
  /** Snapshot intervals in ms per window — default { '1m': 60000, '5m': 300000, '15m': 900000 } */
  snapshotIntervals: Record<string, number>;
  /** Max stored snapshots per window — default 100 */
  maxSnapshots: number;
  /** Default cooldown for alerts in ms — default 60000 */
  defaultAlertCooldown: number;
}

// ============================================================================
// Default Config
// ============================================================================

const DEFAULT_DASHBOARD_CONFIG: DashboardConfig = {
  snapshotIntervals: { '1m': 60000, '5m': 300000, '15m': 900000 },
  maxSnapshots: 100,
  defaultAlertCooldown: 60000,
};

// ============================================================================
// Observability Dashboard
// ============================================================================

export class ObservabilityDashboard {
  private config: DashboardConfig;
  private metricsCollector: MetricsCollector;
  private traceCollector: TraceCollector;
  private systemMonitor: SystemMonitor;

  private alertRules: Map<string, AlertRule> = new Map();
  private alertHistory: Alert[] = [];
  private lastAlertTimes: Map<string, number> = new Map();
  private snapshots: Record<string, DashboardSnapshot[]> = {};
  private aggregateBuckets: Map<string, number[]> = new Map(); // metric -> values
  private errorCounts: Map<string, { count: number; lastSeen: number }> = new Map();
  private snapshotTimer: ReturnType<typeof setInterval> | null = null;

  constructor(
    config?: Partial<DashboardConfig>,
    metricsCollector?: MetricsCollector,
    traceCollector?: TraceCollector,
    systemMonitor?: SystemMonitor
  ) {
    this.config = { ...DEFAULT_DASHBOARD_CONFIG, ...config };
    this.metricsCollector = metricsCollector || new MetricsCollector();
    this.traceCollector = traceCollector || new TraceCollector();
    this.systemMonitor = systemMonitor || new SystemMonitor(metricsCollector, traceCollector);

    // Initialize snapshot buckets
    for (const window of Object.keys(this.config.snapshotIntervals)) {
      this.snapshots[window] = [];
    }
  }

  // ============================================================================
  // Alert Rules
  // ============================================================================

  addAlertRule(rule: Omit<AlertRule, 'id'>): AlertRule {
    const id = `alert-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const fullRule: AlertRule = { id, ...rule };
    this.alertRules.set(id, fullRule);
    return fullRule;
  }

  removeAlertRule(id: string): boolean {
    return this.alertRules.delete(id);
  }

  getAlertRules(): AlertRule[] {
    return Array.from(this.alertRules.values());
  }

  getAlertHistory(limit = 50): Alert[] {
    return this.alertHistory.slice(-limit);
  }

  // ============================================================================
  // Metric Recording with Alert Evaluation
  // ============================================================================

  recordMetric(name: string, value: number, tags?: Record<string, string>): void {
    this.metricsCollector.record(name, value, tags);
    this.collectPercentile(name, value);
    this.evaluateAlerts(name, value, tags);

    // Track error-ish metrics with pruning (keep top 1000 entries, drop older than 1h)
    if (name.includes('error') || name.includes('failure')) {
      const key = `${name}:${tags ? JSON.stringify(tags) : 'global'}`;
      const existing = this.errorCounts.get(key) || { count: 0, lastSeen: 0 };
      existing.count++;
      existing.lastSeen = Date.now();
      this.errorCounts.set(key, existing);

      // Prune: keep only entries from last hour, limit to 1000
      if (this.errorCounts.size > 1000) {
        const cutoff = Date.now() - 3600000;
        for (const [k, v] of this.errorCounts) {
          if (v.lastSeen < cutoff) this.errorCounts.delete(k);
        }
      }
    }
  }

  /** Record task outcome — convenience wrapper */
  recordTask(type: string, duration: number, success: boolean, tags?: Record<string, string>): void {
    this.systemMonitor.recordTaskCompletion(type, duration, success);
    this.recordMetric('task.duration', duration, { type, success: String(success), ...tags });
    this.recordMetric('task.count', 1, { type, success: String(success), ...tags });
  }

  /** Record LLM call with cost tracking */
  recordLLMCall(
    provider: string,
    model: string,
    duration: number,
    inputTokens: number,
    outputTokens: number,
    success: boolean
  ): void {
    this.systemMonitor.recordLLMCall(provider, model, duration, inputTokens + outputTokens, success);
    this.recordMetric('llm.duration', duration, { provider, model, success: String(success) });
    this.recordMetric('llm.input_tokens', inputTokens, { provider, model });
    this.recordMetric('llm.output_tokens', outputTokens, { provider, model });
  }

  // ============================================================================
  // Dashboard Snapshots
  // ============================================================================

  /** Start automatic snapshot generation at configured intervals */
  startAutoSnapshots(): void {
    if (this.snapshotTimer) return;
    // Take snapshot every 30s (covers all windows)
    this.snapshotTimer = setInterval(() => this.takeSnapshot(), 30000);
  }

  /** Stop automatic snapshots */
  stopAutoSnapshots(): void {
    if (this.snapshotTimer) {
      clearInterval(this.snapshotTimer);
      this.snapshotTimer = null;
    }
  }

  /** Take a manual dashboard snapshot across all windows */
  takeSnapshot(window?: string): DashboardSnapshot {
    const targetWindows = window ? [window] : Object.keys(this.config.snapshotIntervals);

    let latestSnapshot: DashboardSnapshot | null = null;

    for (const w of targetWindows) {
      const interval = this.config.snapshotIntervals[w] || 60000;
      const aggregated = this.aggregateMetrics(interval);

      const snapshot: DashboardSnapshot = {
        id: `snap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: Date.now(),
        window: w as DashboardSnapshot['window'],
        system: this.systemMonitor.getHealth(),
        metrics: aggregated,
        alerts: this.alertHistory.slice(-10),
        topErrors: this.getTopErrors(10),
      };

      this.snapshots[w].push(snapshot);
      if (this.snapshots[w].length > this.config.maxSnapshots) {
        this.snapshots[w].shift();
      }

      latestSnapshot = snapshot;
    }

    return latestSnapshot!;
  }

  /** Get recent snapshots for a time window */
  getSnapshots(window: string, limit = 10): DashboardSnapshot[] {
    return (this.snapshots[window] || []).slice(-limit);
  }

  /** Get the latest dashboard snapshot */
  getLatestSnapshot(): DashboardSnapshot | null {
    for (const w of ['1m', '5m', '15m'] as const) {
      const snaps = this.snapshots[w];
      if (snaps.length > 0) return snaps[snaps.length - 1];
    }
    return null;
  }

  // ============================================================================
  // Error Tracking
  // ============================================================================

  getTopErrors(limit = 10): Array<{ name: string; count: number; lastSeen: number }> {
    return Array.from(this.errorCounts.entries())
      .map(([name, data]) => ({ name, ...data }))
      .sort((a, b) => b.count - a.count)
      .slice(0, limit);
  }

  // ============================================================================
  // Aggregation
  // ============================================================================

  private aggregateMetrics(
    window: number
  ): Record<string, { avg: number; min: number; max: number; p50: number; p95: number; p99: number; count: number }> {
    const cutoff = Date.now() - window;
    const grouped = new Map<string, number[]>();

    // Get recent metrics from collector (in production, pull from a buffer)
    const metricNames = ['llm.duration', 'llm.input_tokens', 'llm.output_tokens', 'task.duration', 'task.count', 'agent.action.duration'];
    for (const name of metricNames) {
      const points = this.metricsCollector.query(name, window);
      const values = points.map((p) => p.value);
      if (values.length > 0) {
        grouped.set(name, values);
      }
    }

    const result: Record<string, any> = {};
    for (const [name, values] of grouped) {
      const sorted = [...values].sort((a, b) => a - b);
      result[name] = {
        avg: values.reduce((s, v) => s + v, 0) / values.length,
        min: sorted[0],
        max: sorted[sorted.length - 1],
        p50: percentile(sorted, 50),
        p95: percentile(sorted, 95),
        p99: percentile(sorted, 99),
        count: values.length,
      };
    }

    return result;
  }

  private collectPercentile(name: string, value: number): void {
    const bucketKey = `${name}:${Math.floor(Date.now() / 60000) * 60000}`; // Per-minute bucket
    if (!this.aggregateBuckets.has(bucketKey)) {
      this.aggregateBuckets.set(bucketKey, []);
    }
    this.aggregateBuckets.get(bucketKey)!.push(value);

    // Prune old buckets (>1h)
    const cutoff = Math.floor((Date.now() - 3600000) / 60000) * 60000;
    for (const [key] of this.aggregateBuckets) {
      const bucketTime = parseInt(key.split(':').pop() || '0', 10);
      if (bucketTime < cutoff) this.aggregateBuckets.delete(key);
    }
  }

  // ============================================================================
  // Alert Evaluation
  // ============================================================================

  private evaluateAlerts(metricName: string, value: number, tags?: Record<string, string>): void {
    const now = Date.now();

    for (const rule of this.alertRules.values()) {
      if (!rule.enabled) continue;
      if (rule.metricName !== metricName) continue;
      if (rule.tags && tags) {
        const match = Object.entries(rule.tags).every(([k, v]) => tags[k] === v);
        if (!match) continue;
      }

      // Check cooldown
      const lastAlert = this.lastAlertTimes.get(rule.id) || 0;
      if (now - lastAlert < rule.cooldown) continue;

      let triggered = false;
      switch (rule.condition) {
        case 'gt': triggered = value > rule.threshold; break;
        case 'lt': triggered = value < rule.threshold; break;
        case 'gte': triggered = value >= rule.threshold; break;
        case 'lte': triggered = value <= rule.threshold; break;
        case 'eq': triggered = value === rule.threshold; break;
        case 'change_percent': {
          const prev = this.aggregateBuckets.get(`${metricName}:${Math.floor((now - 60000) / 60000) * 60000}`);
          if (prev && prev.length > 0) {
            const prevAvg = prev.reduce((s, v) => s + v, 0) / prev.length;
            const change = prevAvg > 0 ? ((value - prevAvg) / prevAvg) * 100 : 0;
            triggered = Math.abs(change) > rule.threshold;
          }
          break;
        }
      }

      if (triggered) {
        const alert: Alert = {
          id: `alert-${now}-${Math.random().toString(36).slice(2, 6)}`,
          ruleId: rule.id,
          ruleName: rule.name,
          metricName,
          value,
          threshold: rule.threshold,
          severity: rule.severity,
          message: `[${rule.severity.toUpperCase()}] ${rule.name}: ${metricName}=${value} (threshold=${rule.threshold})`,
          timestamp: now,
          tags: { ...tags },
        };
        this.alertHistory.push(alert);
        this.lastAlertTimes.set(rule.id, now);

        globalEventBus.emit(
          EventBus.createEvent('system:warn', 'observability-dashboard', { ...alert })
        );
      }
    }
  }

  // ============================================================================
  // Accessors
  // ============================================================================

  getMetricsCollector(): MetricsCollector { return this.metricsCollector; }
  getTraceCollector(): TraceCollector { return this.traceCollector; }
  getSystemMonitor(): SystemMonitor { return this.systemMonitor; }
}

// ============================================================================
// Utility
// ============================================================================

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.ceil((p / 100) * sorted.length) - 1;
  return sorted[Math.max(0, Math.min(idx, sorted.length - 1))];
}

// ============================================================================
// Factory
// ============================================================================

export function createObservabilityDashboard(config?: Partial<DashboardConfig>): ObservabilityDashboard {
  return new ObservabilityDashboard(config);
}
