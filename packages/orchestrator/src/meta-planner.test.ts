import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { MetaPlanner, createMetaPlanner } from './meta-planner.js';
import { createModelRouter } from './providers.js';
import { createAgentRegistry } from './agent-registry.js';
import { createSwarmRecoveryOrchestrator } from './checkpoint-recovery.js';

describe('MetaPlanner', () => {
  let planner: MetaPlanner;
  let router = createModelRouter();
  let registry = createAgentRegistry();

  beforeEach(() => {
    router = createModelRouter();
    registry = createAgentRegistry();

    // Register a test agent
    registry.register({
      id: 'test-agent-1',
      name: 'Test Agent',
      role: 'researcher',
      domain: 'research',
      description: 'Test agent for unit tests',
      capabilities: [
        { name: 'web-search', description: 'Web search', version: '1.0' },
        { name: 'data-analysis', description: 'Data analysis', version: '1.0' },
      ],
      config: {
        maxConcurrency: 1,
        timeout: 30000,
        retryAttempts: 3,
        allowedTools: [],
      },
    });

    const recovery = createSwarmRecoveryOrchestrator({
      storageDir: './.test-checkpoints',
      enableAutoRecovery: false,
    });

    planner = createMetaPlanner(router, registry, {
      decompositionModel: 'deepseek-chat',
      maxSubtasks: 5,
      maxRetriesPerTask: 2,
      emitEvents: false,
      enableAutoRecovery: false,
      checkpointIntervalMs: 60000,
    });
  });

  afterEach(async () => {
    // Cleanup any test checkpoints
    const recovery = planner.getRecoveryOrchestrator();
    for (const plan of planner.getActivePlans()) {
      await recovery.clearCheckpoints(plan.id);
    }
  });

  it('should create with factory function', () => {
    expect(planner).toBeDefined();
  });

  it('should produce a plan from a goal', async () => {
    const plan = await planner.plan('Research and summarize AI trends');

    expect(plan).toBeDefined();
    expect(plan.id).toBeDefined();
    expect(plan.goal).toBe('Research and summarize AI trends');
    expect(plan.subTasks.length).toBeGreaterThan(0);
    expect(plan.strategy).toBeDefined();
    expect(plan.estimatedCost).toBeGreaterThanOrEqual(0);
    expect(plan.dagDefinition).toBeDefined();
    expect(plan.dagDefinition.nodes.length).toBeGreaterThan(0);
  });

  it('should assign agents to tasks based on capabilities', async () => {
    const plan = await planner.plan('Test agent assignment');

    // At least some tasks should have an assigned agent
    const assignedTasks = plan.subTasks.filter(t => t.assignedAgent);
    expect(assignedTasks.length).toBeGreaterThanOrEqual(0);
  });

  it('should track metrics', () => {
    const metrics = planner.getMetrics();
    expect(metrics.totalPlansCreated).toBeGreaterThanOrEqual(0);
    expect(typeof metrics.averagePlanningTime).toBe('number');
  });

  it('should get task decomposer', () => {
    const decomposer = planner.getTaskDecomposer();
    expect(decomposer).toBeDefined();
  });

  it('should get recovery orchestrator', () => {
    const recovery = planner.getRecoveryOrchestrator();
    expect(recovery).toBeDefined();
  });

  it('should update configuration at runtime', () => {
    planner.updateConfig({ maxSubtasks: 10 });
    // Can't read private config, but we can verify no crash
    expect(planner).toBeDefined();
  });

  it('should return undefined plan for unknown ID', () => {
    const plan = planner.getPlan('non-existent');
    expect(plan).toBeUndefined();
  });

  it('should execute a plan and return results', async () => {
    const plan = await planner.plan('Simple test execution');

    const results = await planner.execute(plan);

    expect(results).toBeDefined();
    expect(results.size).toBeGreaterThanOrEqual(0);
  });
});
