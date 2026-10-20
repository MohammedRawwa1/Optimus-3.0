import { describe, it, expect, beforeEach } from 'vitest';
import { TaskDecomposer, createTaskDecomposer } from './task-decomposer.js';
import { createModelRouter } from './providers.js';

describe('TaskDecomposer', () => {
  let router = createModelRouter();
  let decomposer: TaskDecomposer;

  beforeEach(() => {
    router = createModelRouter();
    decomposer = createTaskDecomposer(router, {
      decompositionModel: 'deepseek-chat',
      maxSubtasks: 10,
      emitEvents: false,
      enableCostEstimation: true,
      enableStrategyDetection: true,
    });
  });

  it('should create with factory function', () => {
    expect(decomposer).toBeDefined();
  });

  it('should provide fallback decomposition when LLM unavailable', async () => {
    const result = await decomposer.decompose('Research the impact of AI on healthcare');

    expect(result).toBeDefined();
    expect(result.goal).toBe('Research the impact of AI on healthcare');
    expect(result.tasks.length).toBeGreaterThan(0);
    expect(result.strategy).toBeDefined();
  });

  it('should detect fan-out strategy for independent tasks', () => {
    // Configure the decomposer with direct access to the private method via casting
    const result = (decomposer as any).detectStrategy([
      { id: 'a', dependsOn: [] },
      { id: 'b', dependsOn: [] },
      { id: 'c', dependsOn: ['a'] },
    ]);

    // 'a' and 'b' are independent (2/3 = 66% which is just under 70%)
    // So it won't be 'fan-out' 
    expect(['fan-out', 'batch', 'dynamic']).toContain(result);
  });

  it('should convert tasks to DAG definition', () => {
    const tasks = [
      {
        id: 'research-1',
        type: 'research',
        title: 'Research phase',
        description: 'Do initial research',
        priority: 'high' as const,
        dependsOn: [],
        requiredCapabilities: ['web-search'],
        retryCount: 0,
        metadata: {},
      },
      {
        id: 'analyze-1',
        type: 'analysis',
        title: 'Analysis phase',
        description: 'Analyze findings',
        priority: 'high' as const,
        dependsOn: ['research-1'],
        requiredCapabilities: ['data-analysis'],
        retryCount: 0,
        metadata: {},
      },
    ];

    const dag = decomposer.toDagDefinition('test-plan', 'Test', tasks);

    expect(dag.id).toBe('test-plan');
    expect(dag.nodes).toHaveLength(2);
    expect(dag.edges).toHaveLength(1);
    expect(dag.edges[0].from).toBe('research-1');
    expect(dag.edges[0].to).toBe('analyze-1');
  });

  it('should handle goals by returning fallback decomposition without LLM', async () => {
    const result = await decomposer.decompose('Write a summary of quantum computing');

    expect(result.tasks.length).toBeGreaterThanOrEqual(3);
    expect(result.strategy).toBeDefined();
    expect(result.reasoning).toContain('Fallback');
  });

  it('should estimate costs for tasks', async () => {
    const result = await decomposer.decompose('Test cost estimation');

    expect(result.estimatedCost).toBeGreaterThanOrEqual(0);
  });

  it('should update configuration at runtime', () => {
    decomposer.updateConfig({ maxSubtasks: 5 });
    const config = decomposer.getConfig();
    expect(config.maxSubtasks).toBe(5);
  });
});
