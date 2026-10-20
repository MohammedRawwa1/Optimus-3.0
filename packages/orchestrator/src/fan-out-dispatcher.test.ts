/**
 * FanOutDispatcher tests — Phase 2 parallel execution engine
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createFanOutDispatcher, FanOutDispatcher } from './fan-out-dispatcher.js';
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
    id: 'mock-response',
    model: 'deepseek-chat',
    content: '{"result": "mock output"}',
    usage: { promptTokens: 100, completionTokens: 50, totalTokens: 150 },
  }),
});

describe('FanOutDispatcher', () => {
  let dispatcher: FanOutDispatcher;
  let mockRegistry: ReturnType<typeof createMockAgentRegistry>;
  let mockExecutor: ReturnType<typeof createMockProviderExecutor>;

  beforeEach(() => {
    mockRegistry = createMockAgentRegistry();
    mockExecutor = createMockProviderExecutor();
    dispatcher = createFanOutDispatcher(
      mockRegistry,
      mockExecutor as any,
      {
        maxConcurrency: 100,
        maxConcurrencyPerProvider: 25,
        retryAttempts: 1,
        timeout: 5000,
        enableCostGovernance: false,
        enableCheckpointing: false,
        batchSize: 50,
        emitEvents: false,
      }
    );
  });

  it('should create with factory function', () => {
    expect(dispatcher).toBeDefined();
  });

  it('should dispatch tasks and return results', async () => {
    const tasks = [
      { id: 'task-1', type: 'research', input: { query: 'test' }, provider: 'deepseek', model: 'deepseek-chat', priority: 'normal' as const },
      { id: 'task-2', type: 'research', input: { query: 'test-2' }, provider: 'deepseek', model: 'deepseek-chat', priority: 'normal' as const },
    ];

    const results = await dispatcher.dispatchAll(tasks);

    expect(results.size).toBe(2);
    expect(results.get('task-1')?.status).toBe('completed');
    expect(results.get('task-2')?.status).toBe('completed');
  });

  it('should return metrics after dispatch', async () => {
    const tasks = [
      { id: 'task-1', type: 'research', input: {}, provider: 'deepseek', model: 'deepseek-chat', priority: 'normal' as const },
    ];

    await dispatcher.dispatchAll(tasks);

    const metrics = dispatcher.metrics;
    expect(metrics.totalCompleted).toBe(1);
    expect(metrics.activeCount).toBe(0);
  });

  it('should abort between retry attempts', async () => {
    // Executor fails on first attempt with retryable error
    let callCount = 0;

    const failingExecutor = {
      execute: vi.fn().mockImplementation(async () => {
        callCount++;
        if (callCount === 1) {
          throw new Error('Rate limit exceeded');
        }
        return {
          id: 'mock-response',
          model: 'deepseek-chat',
          content: '{}',
          usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
        };
      }),
    };

    const abortDispatcher = createFanOutDispatcher(
      mockRegistry,
      failingExecutor as any,
      {
        maxConcurrency: 100,
        maxConcurrencyPerProvider: 25,
        retryAttempts: 1, // retry loop runs attempt=0 and attempt=1
        timeout: 5000,
        enableCostGovernance: false,
        enableCheckpointing: false,
        batchSize: 50,
        emitEvents: false,
      }
    );

    // Start dispatch — first attempt fails, enters exponential backoff (1000ms)
    const dispatchPromise = abortDispatcher.dispatchAll([
      { id: 'abort-retry-task', type: 'research', input: {}, provider: 'deepseek', model: 'deepseek-chat', priority: 'normal' as const },
    ]);

    // Abort during backoff delay — attempt=1 will check signal before executing
    await new Promise(r => setTimeout(r, 50));
    abortDispatcher.abort();

    const results = await dispatchPromise;
    expect(results.get('abort-retry-task')?.status).toBe('aborted');
  });

  it('should execute a single task', async () => {
    const task = { id: 'single-task', type: 'code', input: { code: 'test' }, provider: 'deepseek', model: 'deepseek-chat', priority: 'normal' as const };
    const result = await dispatcher.executeSingle(task);

    expect(result.status).toBe('completed');
    expect(result.output).toBeDefined();
  });

  it('should handle configuration updates', () => {
    dispatcher.updateConfig({ maxConcurrency: 200 });
    expect(dispatcher.getConfig().maxConcurrency).toBe(200);
  });

  it('should reset state', async () => {
    const tasks = [
      { id: 'reset-task', type: 'research', input: {}, provider: 'deepseek', model: 'deepseek-chat', priority: 'normal' as const },
    ];

    await dispatcher.dispatchAll(tasks);
    expect(dispatcher.metrics.totalCompleted).toBe(1);

    dispatcher.reset();
    expect(dispatcher.metrics.totalCompleted).toBe(0);
  });

  it('should handle provider executor failure with retry', async () => {
    const failExecutor = {
      execute: vi.fn()
        .mockRejectedValueOnce(new Error('Rate limit exceeded'))
        .mockResolvedValueOnce({
          id: 'mock-response',
          model: 'deepseek-chat',
          content: '{"result": "retry success"}',
          usage: { promptTokens: 100, completionTokens: 50, totalTokens: 150 },
        }),
    };

    const retryDispatcher = createFanOutDispatcher(
      mockRegistry,
      failExecutor as any,
      {
        maxConcurrency: 10,
        maxConcurrencyPerProvider: 5,
        retryAttempts: 2,
        timeout: 5000,
        enableCostGovernance: false,
        enableCheckpointing: false,
        batchSize: 50,
        emitEvents: false,
      }
    );

    const task = { id: 'retry-task', type: 'research', input: {}, provider: 'openai', model: 'gpt-4o-mini', priority: 'normal' as const };
    const result = await retryDispatcher.executeSingle(task);

    expect(result.status).toBe('completed');
    expect(failExecutor.execute).toHaveBeenCalledTimes(2);
  });

  it('should get a single result by task ID', async () => {
    const tasks = [
      { id: 'get-result-task', type: 'research', input: {}, provider: 'deepseek', model: 'deepseek-chat', priority: 'normal' as const },
    ];

    await dispatcher.dispatchAll(tasks);
    const result = dispatcher.getResult('get-result-task');

    expect(result).toBeDefined();
    expect(result?.taskId).toBe('get-result-task');
  });

  it('should return undefined for unknown task ID', () => {
    expect(dispatcher.getResult('nonexistent')).toBeUndefined();
  });
});
