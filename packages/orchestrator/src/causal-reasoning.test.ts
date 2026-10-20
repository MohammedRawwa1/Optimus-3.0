import { describe, it, expect } from 'vitest';
import { CausalReasoningAdapter, createCausalReasoningAdapter } from './causal-reasoning.js';

describe('CausalReasoningAdapter', () => {
  it('should create with factory function', () => {
    const adapter = createCausalReasoningAdapter();
    expect(adapter).toBeDefined();
    expect(adapter.getStats().variables).toBe(0);
  });

  it('should observe events and build graph', () => {
    const adapter = createCausalReasoningAdapter();
    adapter.observeEvent({
      id: 'evt-1',
      timestamp: Date.now(),
      variables: { cpu: 0.8, memory: 0.6, responseTime: 200 },
      outcome: 'positive',
      confidence: 0.9,
    });

    const stats = adapter.getStats();
    expect(stats.events).toBe(1);
    expect(stats.variables).toBe(3);
    expect(stats.edges).toBeGreaterThan(0);
  });

  it('should estimate causal effects', () => {
    const adapter = createCausalReasoningAdapter();

    // Add correlated events
    for (let i = 0; i < 10; i++) {
      adapter.observeEvent({
        id: `evt-${i}`,
        timestamp: Date.now() + i * 1000,
        variables: { load: 0.5 + i * 0.05, latency: 100 + i * 20 },
        outcome: i < 7 ? 'negative' : 'positive',
        confidence: 0.8,
      });
    }

    const effect = adapter.estimateCausalEffect('load', 'latency');
    expect(effect).not.toBeNaN();
  });

  it('should propose interventions', () => {
    const adapter = createCausalReasoningAdapter();

    for (let i = 0; i < 5; i++) {
      adapter.observeEvent({
        id: `evt-${i}`,
        timestamp: Date.now() + i * 1000,
        variables: { cpu: 0.3 + i * 0.1, memory: 0.4 + i * 0.1, throughput: 1000 - i * 100 },
        outcome: i < 2 ? 'positive' : 'negative',
        confidence: 0.7,
      });
    }

    const interventions = adapter.proposeIntervention('throughput', 1200);
    expect(Array.isArray(interventions)).toBe(true);
  });

  it('should handle counterfactual queries', () => {
    const adapter = createCausalReasoningAdapter();

    adapter.observeEvent({
      id: 'evt-base',
      timestamp: Date.now(),
      variables: { x: 10, y: 20, z: 30 },
      outcome: 'positive',
      confidence: 1.0,
    });

    const result = adapter.reasonCounterfactual({
      targetVariable: 'z',
      proposedAction: { x: 15 },
      currentState: { x: 10, y: 20, z: 30 },
    });

    expect(result).toBeDefined();
    expect(typeof result.predictedOutcome).toBe('number');
    expect(result.confidence).toBeGreaterThanOrEqual(0);
  });

  it('should reset state', () => {
    const adapter = createCausalReasoningAdapter();
    adapter.observeEvent({
      id: 'evt-1', timestamp: Date.now(),
      variables: { a: 1 }, outcome: 'positive', confidence: 0.5,
    });
    adapter.reset();
    expect(adapter.getStats().events).toBe(0);
    expect(adapter.getStats().edges).toBe(0);
  });

  it('should find causal paths', () => {
    const adapter = createCausalReasoningAdapter();
    adapter.observeEvent({
      id: 'evt-1', timestamp: Date.now(),
      variables: { a: 1, b: 2 }, outcome: 'positive', confidence: 1.0,
    });
    adapter.observeEvent({
      id: 'evt-2', timestamp: Date.now(),
      variables: { b: 3, c: 4 }, outcome: 'positive', confidence: 1.0,
    });

    const paths = adapter.findCausalPaths('a', 'c');
    expect(Array.isArray(paths)).toBe(true);
  });
});
