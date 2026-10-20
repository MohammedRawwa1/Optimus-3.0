/**
 * ResultAggregator tests — Phase 3 synthesis and deduplication
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { createResultAggregator, ResultAggregator } from './result-aggregator.js';
import type { FanOutResult } from './fan-out-dispatcher.js';

// Test helpers
const makeResult = (
  overrides: Partial<FanOutResult> & { taskId: string }
): FanOutResult => ({
  taskId: overrides.taskId,
  status: 'completed',
  output: { content: `Output from ${overrides.taskId}` },
  error: null,
  executionTimeMs: 100,
  cost: 0.01,
  checkpointId: null,
  retriesAttempted: 0,
  ...overrides,
});

const makeTextResult = (taskId: string, content: string): FanOutResult =>
  makeResult({ taskId, output: { content } });

describe('ResultAggregator', () => {
  let aggregator: ResultAggregator;

  beforeEach(() => {
    aggregator = createResultAggregator({
      emitEvents: false,
      similarityThreshold: 0.8,
    });
  });

  it('should create with factory function', () => {
    expect(aggregator).toBeDefined();
  });

  it('should handle empty inputs', async () => {
    const result = await aggregator.aggregate([]);
    expect(result.output).toBeDefined();
    expect(result.output.empty).toBe(true);
    expect(result.summary.totalInputs).toBe(0);
  });

  it('should filter out failed results', async () => {
    const results = [
      makeResult({ taskId: 'task-1', status: 'completed' }),
      makeResult({ taskId: 'task-2', status: 'failed', output: null, error: 'fail' }),
      makeResult({ taskId: 'task-3', status: 'skipped', output: null, error: 'skip' }),
    ];

    const agg = await aggregator.aggregate(results);
    expect(agg.summary.totalInputs).toBe(3);
    expect(agg.summary.uniqueCount).toBe(1); // Only task-1 is valid
  });

  it('should deduplicate exact duplicates', async () => {
    const results = [
      makeTextResult('task-1', 'The sky is blue.'),
      makeTextResult('task-2', 'The sky is blue.'),
    ];

    const agg = await aggregator.aggregate(results);
    expect(agg.summary.duplicatesRemoved).toBe(1);
    expect(agg.summary.uniqueCount).toBe(1);
  });

  it('should detect near-duplicates via Jaccard similarity', async () => {
    // Use text where one is a subset of the other for high Jaccard
    const results = [
      makeTextResult('task-1', 'Einstein developed the theory of relativity 1905.'),
      makeTextResult('task-2', 'Einstein developed the theory of relativity.'),
    ];

    const agg = await aggregator.aggregate(results);
    expect(agg.summary.duplicatesRemoved).toBe(1);
    expect(agg.summary.uniqueCount).toBe(1);
  });

  it('should keep dissimilar results as unique', async () => {
    const results = [
      makeTextResult('task-1', 'Python is a programming language used by many developers.'),
      makeTextResult('task-2', 'Quantum computing uses qubits for computation.'),
    ];

    const agg = await aggregator.aggregate(results);
    expect(agg.summary.duplicatesRemoved).toBe(0);
    expect(agg.summary.uniqueCount).toBe(2);
  });

  it('should concatenate results with concatenate strategy', async () => {
    const results = [
      makeResult({ taskId: 'a', output: { items: ['alpha'] } }),
      makeResult({ taskId: 'b', output: { items: ['beta', 'gamma'] } }),
    ];

    const agg = await aggregator.aggregate(results, { strategy: 'concatenate' });
    expect(Array.isArray(agg.output.items)).toBe(true);
    expect((agg.output.items as string[]).length).toBe(3);
    expect(agg.output.items).toEqual(['alpha', 'beta', 'gamma']);
  });

  it('should deep-merge results with deep-merge strategy', async () => {
    const results = [
      makeResult({ taskId: 'a', output: { config: { host: 'localhost', port: 8080 } } }),
      makeResult({ taskId: 'b', output: { config: { host: 'localhost', debug: true } } }),
    ];

    const agg = await aggregator.aggregate(results, { strategy: 'deep-merge' });
    expect(agg.output.config).toBeDefined();
    const cfg = agg.output.config as Record<string, unknown>;
    expect(cfg.host).toBe('localhost');
    expect(cfg.port).toBe(8080);
    expect(cfg.debug).toBe(true);
  });

  it('should vote-merge results with vote strategy', async () => {
    const results = [
      makeResult({ taskId: 'a', output: { color: 'blue' } }),
      makeResult({ taskId: 'b', output: { color: 'blue' } }),
      makeResult({ taskId: 'c', output: { color: 'red' } }),
    ];

    const agg = await aggregator.aggregate(results, { strategy: 'vote' });
    expect(agg.output.color).toBe('blue');
  });

  it('should pick first result with priority strategy', async () => {
    const results = [
      makeResult({ taskId: 'a', output: { value: 'first', other: 'keep' } }),
      makeResult({ taskId: 'b', output: { value: 'second' } }),
    ];

    const agg = await aggregator.aggregate(results, { strategy: 'priority' });
    expect(agg.output.value).toBe('first');
    expect(agg.output.other).toBe('keep');
  });

  it('should pick latest result with latest strategy', async () => {
    const results = [
      makeResult({ taskId: 'slow', executionTimeMs: 5000, output: { value: 'old' } }),
      makeResult({ taskId: 'fast', executionTimeMs: 100, output: { value: 'new' } }),
    ];

    const agg = await aggregator.aggregate(results, { strategy: 'latest' });
    expect(agg.output.value).toBe('old');
  });

  it('should use type-specific strategies', async () => {
    const results = [
      makeResult({ taskId: 'a', output: { color: 'blue' } }),
      makeResult({ taskId: 'b', output: { color: 'blue' } }),
      makeResult({ taskId: 'c', output: { color: 'red' } }),
    ];

    // 'analysis' type uses 'vote' strategy by default
    const agg = await aggregator.aggregate(results, { type: 'analysis' });
    expect(agg.output.color).toBe('blue');
    expect(agg.summary.strategyUsed).toBe('vote');
  });

  it('should track provenance when enabled', async () => {
    const results = [
      makeResult({ taskId: 'prov-1', output: { keyA: 'val1' } }),
      makeResult({ taskId: 'prov-2', output: { keyB: 'val2' } }),
    ];

    const agg = await aggregator.aggregate(results);
    expect(agg.provenance).toBeDefined();
    expect(agg.provenance!.keyA).toContain('prov-1');
    expect(agg.provenance!.keyB).toContain('prov-2');
  });

  it('should preserve individual results when configured', async () => {
    const results = [
      makeTextResult('preserve-1', 'Result number one unique content example here.'),
      makeTextResult('preserve-2', 'Result number two different content example here.'),
    ];

    const agg = await aggregator.aggregate(results);
    expect(agg.individualResults).toBeDefined();
    expect(agg.individualResults!.length).toBe(2);
  });

  it('should aggregate from a Map', async () => {
    const map = new Map<string, FanOutResult>([
      ['a', makeTextResult('a', 'Alpha result from map source first.')],
      ['b', makeTextResult('b', 'Beta result from map source second.')],
    ]);

    const agg = await aggregator.aggregateFromMap(map);
    expect(agg.summary.totalInputs).toBe(2);
    expect(agg.summary.uniqueCount).toBe(2);
  });

  it('should return summary metadata', async () => {
    const results = [makeTextResult('meta-1', 'Hello world.')];
    const agg = await aggregator.aggregate(results);

    expect(agg.summary.totalInputs).toBe(1);
    expect(agg.summary.processingTimeMs).toBeGreaterThanOrEqual(0);
    expect(agg.summary.mergeCount).toBeGreaterThanOrEqual(1);
  });

  it('should handle updateConfig', () => {
    aggregator.updateConfig({ similarityThreshold: 0.9 });
    expect(aggregator.getConfig().similarityThreshold).toBe(0.9);
  });
});
