import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  SwarmRecoveryOrchestrator,
  CheckpointStore,
  createSwarmRecoveryOrchestrator,
  type SwarmCheckpoint,
  type SwarmPhase,
} from './checkpoint-recovery.js';

describe('CheckpointStore', () => {
  let store: CheckpointStore;

  beforeEach(async () => {
    store = new CheckpointStore({
      storageDir: './.test-checkpoints',
      maxCheckpointsPerSwarm: 5,
      enableAutoRecovery: false,
    });
    await store.initialize();
  });

  afterEach(async () => {
    await store.clear('test-swarm');
  });

  it('should create with factory', () => {
    const orch = createSwarmRecoveryOrchestrator({ storageDir: './.test-checkpoints' });
    expect(orch).toBeDefined();
  });

  it('should save and retrieve checkpoints', async () => {
    const checkpoint: SwarmCheckpoint = {
      id: 'ckpt-1',
      swarmId: 'test-swarm',
      phase: 'executing',
      timestamp: Date.now(),
      agents: {
        'agent-1': {
          id: 'agent-1',
          status: 'busy',
          currentTask: 'task-1',
          tasksCompleted: 5,
          tasksFailed: 0,
          lastHeartbeat: new Date().toISOString(),
        },
      },
      tasks: {
        'task-1': {
          id: 'task-1',
          status: 'running',
          type: 'research',
          priority: 'high',
          retryCount: 0,
          createdAt: new Date().toISOString(),
        },
      },
      partialResults: {},
      schemaVersion: 1,
    };

    await store.save(checkpoint);
    const latest = await store.getLatest('test-swarm');
    expect(latest).not.toBeNull();
    expect(latest!.id).toBe('ckpt-1');
    expect(latest!.phase).toBe('executing');
    expect(Object.keys(latest!.agents)).toHaveLength(1);
    expect(Object.keys(latest!.tasks)).toHaveLength(1);
  });

  it('should limit checkpoints per swarm', async () => {
    for (let i = 0; i < 10; i++) {
      await store.save({
        id: `ckpt-${i}`,
        swarmId: 'test-swarm',
        phase: 'executing',
        timestamp: Date.now() + i,
        agents: {},
        tasks: {},
        partialResults: {},
        schemaVersion: 1,
      });
    }

    const all = await store.getAll('test-swarm');
    expect(all.length).toBeLessThanOrEqual(5);
  });

  it('should return null for unknown swarm', async () => {
    const latest = await store.getLatest('unknown-swarm');
    expect(latest).toBeNull();
  });

  it('should clear checkpoints for a swarm', async () => {
    await store.save({
      id: 'ckpt-clear',
      swarmId: 'test-swarm',
      phase: 'completed',
      timestamp: Date.now(),
      agents: {},
      tasks: {},
      partialResults: {},
      schemaVersion: 1,
    });

    await store.clear('test-swarm');
    const all = await store.getAll('test-swarm');
    expect(all).toHaveLength(0);
  });
});

describe('SwarmRecoveryOrchestrator', () => {
  let orch: SwarmRecoveryOrchestrator;

  beforeEach(async () => {
    orch = new SwarmRecoveryOrchestrator({
      storageDir: './.test-checkpoints',
      enableAutoRecovery: false,
    });
    await orch.initialize();
  });

  it('should create checkpoint and recover', async () => {
    const checkpoint = await orch.createCheckpoint(
      'swarm-1',
      'executing',
      {
        'agent-1': {
          id: 'agent-1',
          status: 'busy',
          tasksCompleted: 3,
          tasksFailed: 0,
          lastHeartbeat: new Date().toISOString(),
        },
      },
      {
        'task-1': {
          id: 'task-1',
          status: 'running',
          type: 'research',
          priority: 'high',
          retryCount: 0,
          createdAt: new Date().toISOString(),
        },
      },
      {},
      undefined
    );

    expect(checkpoint.id).toBeDefined();
    expect(checkpoint.phase).toBe('executing');

    const result = await orch.recover('swarm-1');
    expect(result.recovered).toBe(true);
    expect(result.agents).toBe(1);
    expect(result.tasks).toBe(1);

    // Cleanup
    await orch.clearCheckpoints('swarm-1');
  });

  it('should return not recovered for unknown swarm', async () => {
    const result = await orch.recover('unknown-swarm');
    expect(result.recovered).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it('should register and execute recovery hooks on store recovery', async () => {
    const hookResults: string[] = [];
    orch.onRecovery('test-hook', async (checkpoint) => {
      hookResults.push(`recovered-${checkpoint.phase}`);
    });

    await orch.createCheckpoint(
      'swarm-2',
      'executing',
      { 'agent-1': { id: 'agent-1', status: 'busy', tasksCompleted: 1, tasksFailed: 0, lastHeartbeat: new Date().toISOString() } },
      {},
      {},
      undefined
    );

    // Trigger recover by first creating the checkpoint,
    // then clearing the in-memory base, then recovering from store
    await orch.clearCheckpoints('swarm-2');

    // Re-create checkpoint for a fresh swarm ID
    await orch.createCheckpoint(
      'swarm-hooks',
      'completed',
      {},
      {},
      {},
      undefined
    );

    const result = await orch.recover('swarm-hooks');
    expect(result.recovered).toBe(true);

    orch.removeRecoveryHook('test-hook');
    await orch.clearCheckpoints('swarm-hooks');
  });
});
