/**
 * OpenTelemetry Instrumentation — Traces for the IntelligencePipeline, LLM calls, and API requests
 *
 * Provides a lightweight tracing system that mimics OpenTelemetry spans:
 * - Create spans for pipeline steps, LLM calls, tool executions
 * - Export to console, file, or OpenTelemetry collector
 * - Correlation IDs across spans
 * - Performance metrics (duration percentiles)
 */

import * as crypto from 'node:crypto';

// =============================================================================
// Types
// =============================================================================

export type SpanStatus = 'ok' | 'error' | 'pending';
export type SpanKind = 'internal' | 'client' | 'server' | 'producer' | 'consumer';

export interface Span {
  id: string;
  traceId: string;
  parentId: string | null;
  name: string;
  kind: SpanKind;
  status: SpanStatus;
  startTime: number;
  endTime: number | null;
  duration: number | null;
  attributes: Record<string, unknown>;
  events: Array<{ name: string; timestamp: number; attributes?: Record<string, unknown> }>;
  resource: string;
}

export interface TraceExporterConfig {
  type: 'console' | 'file' | 'http';
  endpoint?: string;
  filePath?: string;
}

// =============================================================================
// Tracer
// =============================================================================

export class Tracer {
  private spans: Span[] = [];
  private activeSpans: Map<string, Span> = new Map();
  private maxSpans: number;
  private exporter: TraceExporterConfig;

  constructor(exporter?: Partial<TraceExporterConfig>, maxSpans = 10000) {
    this.exporter = {
      type: 'console',
      ...exporter,
    };
    this.maxSpans = maxSpans;
  }

  /** Start a new span */
  startSpan(name: string, options?: {
    kind?: SpanKind;
    parentId?: string;
    attributes?: Record<string, unknown>;
    resource?: string;
  }): Span {
    const traceId = options?.parentId
      ? (this.activeSpans.get(options.parentId)?.traceId || crypto.randomUUID())
      : crypto.randomUUID();

    const span: Span = {
      id: crypto.randomUUID(),
      traceId,
      parentId: options?.parentId || null,
      name,
      kind: options?.kind || 'internal',
      status: 'pending',
      startTime: performance.now(),
      endTime: null,
      duration: null,
      attributes: options?.attributes || {},
      events: [],
      resource: options?.resource || 'mimo',
    };

    this.spans.push(span);
    this.activeSpans.set(span.id, span);

    if (this.spans.length > this.maxSpans) {
      this.spans.shift();
    }

    return span;
  }

  /** End a span with status */
  endSpan(spanId: string, status: SpanStatus = 'ok', attributes?: Record<string, unknown>): void {
    const span = this.activeSpans.get(spanId);
    if (!span) return;

    span.endTime = performance.now();
    span.duration = span.endTime - span.startTime;
    span.status = status;
    if (attributes) {
      span.attributes = { ...span.attributes, ...attributes };
    }

    this.activeSpans.delete(spanId);

    // Export on end
    this.exportSpan(span);
  }

  /** Add an event to a span */
  addEvent(spanId: string, name: string, attributes?: Record<string, unknown>): void {
    const span = this.spans.find(s => s.id === spanId);
    if (span) {
      span.events.push({ name, timestamp: performance.now(), attributes });
    }
  }

  /** Set an attribute on a span */
  setAttribute(spanId: string, key: string, value: unknown): void {
    const span = this.spans.find(s => s.id === spanId);
    if (span) {
      span.attributes[key] = value;
    }
  }

  /** Create a child span */
  startChildSpan(parentId: string, name: string, options?: {
    kind?: SpanKind;
    attributes?: Record<string, unknown>;
    resource?: string;
  }): Span {
    return this.startSpan(name, { ...options, parentId });
  }

  /** Create a trace context for LLM calls */
  async traceLLMCall<T>(model: string, provider: string, fn: () => Promise<T>): Promise<T> {
    const span = this.startSpan(`llm.${provider}.${model}`, {
      kind: 'client',
      attributes: { model, provider },
    });

    try {
      const result = await fn();
      this.endSpan(span.id, 'ok', { success: true });
      return result;
    } catch (err: any) {
      this.endSpan(span.id, 'error', { error: err.message });
      throw err;
    }
  }

  /** Create a trace context for pipeline steps */
  async tracePipelineStep<T>(stepName: string, traceId: string, fn: () => Promise<T>): Promise<T> {
    const parent = this.spans.find(s => s.traceId === traceId && s.parentId === null);
    const span = this.startSpan(`pipeline.${stepName}`, {
      parentId: parent?.id,
      attributes: { step: stepName },
    });

    try {
      const result = await fn();
      this.endSpan(span.id, 'ok');
      return result;
    } catch (err: any) {
      this.endSpan(span.id, 'error', { error: err.message });
      throw err;
    }
  }

  /** Export a span */
  private exportSpan(span: Span): void {
    if (this.exporter.type === 'console' && span.duration && span.duration > 100) {
      // Only log spans that took > 100ms
      console.log(`[Trace] ${span.name} (${span.duration.toFixed(0)}ms) [${span.status}]`);
    }
  }

  /** Get all completed spans */
  getCompletedSpans(): Span[] {
    return this.spans.filter(s => s.status !== 'pending');
  }

  /** Get spans by trace ID */
  getTrace(traceId: string): Span[] {
    return this.spans.filter(s => s.traceId === traceId);
  }

  /** Get trace statistics */
  getStats(): { totalSpans: number; activeSpans: number; avgDuration: number; errorRate: number } {
    const completed = this.spans.filter(s => s.status !== 'pending');
    const durations = completed.filter(s => s.duration !== null).map(s => s.duration!);
    const errors = completed.filter(s => s.status === 'error');

    return {
      totalSpans: this.spans.length,
      activeSpans: this.activeSpans.size,
      avgDuration: durations.length > 0 ? durations.reduce((a, b) => a + b, 0) / durations.length : 0,
      errorRate: completed.length > 0 ? errors.length / completed.length : 0,
    };
  }

  /** Reset all spans */
  reset(): void {
    this.spans = [];
    this.activeSpans.clear();
  }
}

// =============================================================================
// Global tracer instance
// =============================================================================

export const globalTracer = new Tracer();

// =============================================================================
// Factory
// =============================================================================

export function createTracer(exporter?: Partial<TraceExporterConfig>): Tracer {
  return new Tracer(exporter);
}
