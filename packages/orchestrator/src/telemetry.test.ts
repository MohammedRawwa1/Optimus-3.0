import { describe, it, expect, beforeEach } from 'vitest';
import { Tracer, createTracer } from './telemetry.js';

describe('Tracer', () => {
  let tracer: Tracer;

  beforeEach(() => {
    tracer = createTracer();
  });

  it('should create with factory function', () => {
    expect(tracer).toBeDefined();
  });

  it('should start and end spans', () => {
    const span = tracer.startSpan('test-span');
    expect(span.name).toBe('test-span');
    expect(span.status).toBe('pending');
    expect(span.id).toBeDefined();
    expect(span.traceId).toBeDefined();

    tracer.endSpan(span.id, 'ok');
    const completed = tracer.getCompletedSpans();
    expect(completed).toHaveLength(1);
    expect(completed[0].status).toBe('ok');
  });

  it('should create child spans', () => {
    const parent = tracer.startSpan('parent');
    const child = tracer.startChildSpan(parent.id, 'child', { attributes: { key: 'value' } });

    expect(child.parentId).toBe(parent.id);
    expect(child.traceId).toBe(parent.traceId);
    expect(child.attributes.key).toBe('value');
  });

  it('should add events to spans', () => {
    const span = tracer.startSpan('event-span');
    tracer.addEvent(span.id, 'test-event', { detail: 'info' });

    expect(span.events).toHaveLength(1);
    expect(span.events[0].name).toBe('test-event');
    expect(span.events[0].attributes?.detail).toBe('info');
  });

  it('should set attributes on spans', () => {
    const span = tracer.startSpan('attr-span');
    tracer.setAttribute(span.id, 'color', 'blue');
    expect(span.attributes.color).toBe('blue');
  });

  it('should trace LLM calls', async () => {
    const result = await tracer.traceLLMCall('claude-sonnet-4', 'anthropic', async () => {
      return { text: 'Hello' };
    });
    expect(result).toEqual({ text: 'Hello' });

    const completed = tracer.getCompletedSpans();
    expect(completed.length).toBeGreaterThanOrEqual(1);
    expect(completed[0].name).toContain('llm');
  });

  it('should trace pipeline steps', async () => {
    const result = await tracer.tracePipelineStep('data-processing', 'trace-1', async () => {
      return { processed: true };
    });
    expect(result).toEqual({ processed: true });

    const completed = tracer.getCompletedSpans();
    expect(completed.length).toBeGreaterThanOrEqual(1);
    expect(completed[0].name).toContain('pipeline');
  });

  it('should get spans by trace ID', () => {
    const span1 = tracer.startSpan('step-1');
    // Create child span before ending parent (active span lookup)
    const span2 = tracer.startChildSpan(span1.id, 'step-2');
    tracer.endSpan(span2.id, 'ok');
    tracer.endSpan(span1.id, 'ok');

    const trace = tracer.getTrace(span1.traceId);
    expect(trace.length).toBe(2);
    expect(trace[0].traceId).toBe(span1.traceId);
    expect(trace[1].traceId).toBe(span1.traceId);
  });

  it('should collect trace statistics', () => {
    tracer.startSpan('span-1');
    tracer.startSpan('span-2');

    const stats = tracer.getStats();
    expect(stats.totalSpans).toBe(2);
    expect(stats.activeSpans).toBe(2);
    expect(typeof stats.avgDuration).toBe('number');
  });

  it('should reset all spans', () => {
    tracer.startSpan('temp-span');
    expect(tracer.getStats().totalSpans).toBe(1);

    tracer.reset();
    expect(tracer.getStats().totalSpans).toBe(0);
  });

  it('should handle LLM call errors', async () => {
    await expect(
      tracer.traceLLMCall('test-model', 'test', async () => {
        throw new Error('Test error');
      })
    ).rejects.toThrow('Test error');

    const completed = tracer.getCompletedSpans();
    expect(completed.length).toBeGreaterThanOrEqual(1);
    expect(completed[0].status).toBe('error');
  });
});
