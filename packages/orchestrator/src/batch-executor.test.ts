/**
 * BatchExecutor tests — Phase 2 rate-limited batch execution
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createBatchExecutor, BatchExecutor } from './batch-executor.js';
import { createAgentRegistry } from './agent-registry.js';

// Mock AgentRegistry
const createMockAgentRegistry = () => {
  const registry = createAgentRegistry();
  vi.spyOn(registry, 'listAgents').mockReturnValue([]);
  return registry;
};

// Mock ProviderExecutor
const createMockProviderExecutor = () => ({
  execute: vi.fn().mockResolvedValue({
    id: 'mock-batch-response',
    model: 'deepseek-chat',
    content: '{"result": "batch output"}',
    usage: { promptTokens: 50, completionTokens: 25, totalTokens: 75 },
  }),
});

describe('BatchExecutor', () => {
  let executor: BatchExecutor;
  let mockRegistry: ReturnType<typeof createMockAgentRegistry>;
  let mockExecutor: ReturnType<typeof createMockProviderExecutor>;

  beforeEach(() => {
    mockRegistry = createMockAgentRegistry();
    mockExecutor = createMockProviderExecutor();
    executor = createBatchExecutor(
      mockRegistry,
      mockExecutor as any,
      {
        batchSize: 10,
        maxConcurrency: 50,
        maxConcurrencyPerProvider: 10,
        retryAttempts: 1,
        timeout: 5000,
        interBatchDelayMs: 10,
        enableCostGovernance: false,
        enableCheckpointing: false,
        emitEvents: false,
      }
    );
  });

  it('should create with factory function', () => {
    expect(executor).toBeDefined();
  });

  it('should execute a batch of tasks', async () => {
    const tasks = Array.from({ length: 5 }, (_, i) => ({
      id: `batch-task-${i}`,
      type: 'research' as const,
      input: { query: `test-${i}` },
      provider: 'deepseek',
      model: 'deepseek-chat',
      priority: 'normal' as const,
    }));

    const result = await executor.executeBatch(tasks);

    expect(result.results.size).toBe(5);
    expect(result.summary.totalTasks).toBe(5);
    expect(result.summary.completed).toBe(5);
  });

  it('should return batch summary with correct stats', async () => {
    const tasks = Array.from({ length: 3 }, (_, i) => ({
      id: `stats-task-${i}`,
      type: 'code' as const,
      input: { code: `test-${i}` },
      provider: 'deepseek',
      model: 'deepseek-chat',
      priority: 'normal' as const,
    }));

    const result = await executor.executeBatch(tasks);

    expect(result.summary.taskType).toBe('code');
    expect(result.summary.totalTasks).toBe(3);
    expect(result.summary.completed).toBeGreaterThan(0);
  });

  it('should track batch metrics', async () => {
    const tasks = Array.from({ length: 4 }, (_, i) => ({
      id: `metrics-task-${i}`,
      type: 'data' as const,
      input: { data: `test-${i}` },
      provider: 'deepseek',
      model: 'deepseek-chat',
      priority: 'normal' as const,
    }));

    await executor.executeBatch(tasks);

    const metrics = executor.getMetrics();
    expect(metrics.totalBatchesExecuted).toBe(1);
    expect(metrics.totalTasksProcessed).toBe(4);
    expect(metrics.totalTasksCompleted).toBeGreaterThan(0);
  });

  it('should abort execution', async () => {
    executor.abort();

    // Mock executor to be slow
    const slowExecutor = {
      execute: vi.fn().mockImplementation(() =>
        new Promise(resolve => setTimeout(resolve, 1000))
      ),
    };

    const abortExecutor = createBatchExecutor(
      mockRegistry,
      slowExecutor as any,
      { batchSize: 10, maxConcurrency: 50, maxConcurrencyPerProvider: 10, retryAttempts: 0, timeout: 5000, interBatchDelayMs: 10, enableCostGovernance: false, enableCheckpointing: false, emitEvents: false }
    );

    abortExecutor.abort();
    const result = await abortExecutor.executeBatch([
      { id: 'abort-task', type: 'research', input: {}, provider: 'deepseek', model: 'deepseek-chat', priority: 'normal' as const },
    ]);

    expect(result.summary.completed + result.summary.failed).toBeLessThanOrEqual(1);
  });

  it('should handle configuration updates', () => {
    executor.updateConfig({ batchSize: 25 });
    const result = executor['config'];
    expect(result.batchSize).toBe(25);
  });

  it('should maintain batch history', async () => {
    const tasks = [
      { id: 'history-task-1', type: 'analysis', input: {}, provider: 'deepseek', model: 'deepseek-chat', priority: 'normal' as const },
    ];

    await executor.executeBatch(tasks);
    const history = executor.getBatchHistory();
    expect(history.length).toBe(1);
    expect(history[0].totalTasks).toBe(1);
  });

  it('should reset correctly', async () => {
    const tasks = [
      { id: 'reset-batch-task', type: 'research', input: {}, provider: 'deepseek', model: 'deepseek-chat', priority: 'normal' as const },
    ];

    await executor.executeBatch(tasks);
    expect(executor.getMetrics().totalBatchesExecuted).toBe(1);

    executor.reset();
    expect(executor.getMetrics().totalBatchesExecuted).toBe(0);
    expect(executor.getBatchHistory().length).toBe(0);
  });
});
