import { describe, it, expect } from 'vitest';
import { createWorkflowRunner } from './workflow-runner.js';
import type { WorkflowDefinition, WorkflowStep } from './workflow-model.js';

function step(over: Partial<WorkflowStep> & { id: string }): WorkflowStep {
  return { type: 'action', label: 'Do it', description: '', config: {}, x: 0, y: 0, ...over };
}

function def(steps: WorkflowStep[]): WorkflowDefinition {
  return { id: 'wf', name: 'Test', description: '', status: 'idle', lastRun: 'Never', trigger: 'Manual', steps };
}

const noSleep = { sleep: async () => {} };

describe('WorkflowRunner', () => {
  it('runs trigger → wait → notification and records honest outputs', async () => {
    const runner = createWorkflowRunner({ runtime: { execute: async () => ({ success: true, content: '' }) }, ...noSleep });
    const state = await runner.run(
      def([
        step({ id: 'a', type: 'trigger', config: { event: 'push' } }),
        step({ id: 'b', type: 'wait', config: { duration: 1, unit: 'seconds' } }),
        step({ id: 'c', type: 'notification', config: { channel: '#ops' } }),
      ]),
      'run-1'
    );

    expect(state.status).toBe('completed');
    expect(state.nodeStates).toEqual({ a: 'completed', b: 'completed', c: 'completed' });
    expect(state.nodeOutputs.a).toBe('trigger: push');
    expect(state.nodeOutputs.b).toBe('waited 1000ms');
    // No gateway is wired, so the notification honestly reports that.
    expect(state.nodeOutputs.c).toContain('no gateway configured');
    expect(runner.getRun('run-1')).toBe(state);
  });

  it('executes an action through the runtime and captures its output', async () => {
    const prompts: string[] = [];
    const runner = createWorkflowRunner({
      runtime: {
        execute: async (req) => {
          prompts.push(req.message);
          return { success: true, content: 'lint passed', error: undefined };
        },
      },
      ...noSleep,
    });

    const state = await runner.run(
      def([step({ id: 'a', type: 'trigger' }), step({ id: 'b', type: 'action', label: 'Run Linter', config: { agent: 'Epsilon-1', task: 'lint' } })]),
      'run-2'
    );

    expect(state.status).toBe('completed');
    expect(state.nodeOutputs.b).toBe('lint passed');
    expect(prompts[0]).toContain('Run Linter');
    expect(prompts[0]).toContain('Epsilon-1');
  });

  it('halts and skips the remainder when a condition is not met', async () => {
    const runner = createWorkflowRunner({ runtime: { execute: async () => ({ success: true, content: 'ok' }) }, ...noSleep });
    const state = await runner.run(
      def([
        step({ id: 'a', type: 'action' }),
        step({ id: 'b', type: 'condition', config: { operator: 'contains', value: 'PASS' } }),
        step({ id: 'c', type: 'action' }),
      ]),
      'run-3'
    );

    expect(state.status).toBe('completed');
    expect(state.nodeStates.b).toBe('skipped');
    expect(state.nodeStates.c).toBe('skipped');
    expect(state.nodeStates.a).toBe('completed');
  });

  it('fails the run with the real error when an action fails', async () => {
    const runner = createWorkflowRunner({
      runtime: { execute: async () => ({ success: false, content: '', error: 'provider 401' }) },
      ...noSleep,
    });
    const state = await runner.run(def([step({ id: 'a', type: 'trigger' }), step({ id: 'b', type: 'action' })]), 'run-4');

    expect(state.status).toBe('failed');
    expect(state.nodeStates.b).toBe('failed');
    expect(state.error).toContain('provider 401');
  });

  it('fails a subflow that references an unknown workflow', async () => {
    const runner = createWorkflowRunner({ runtime: { execute: async () => ({ success: true, content: 'ok' }) }, ...noSleep });
    const state = await runner.run(def([step({ id: 'a', type: 'subflow', config: { workflowId: 'nope' } })]), 'run-5');
    expect(state.status).toBe('failed');
    expect(state.error).toContain('unknown workflow');
  });

  it('returns false cancelling an unknown run', () => {
    const runner = createWorkflowRunner({ runtime: { execute: async () => ({ success: true, content: '' }) }, ...noSleep });
    expect(runner.cancel('nope')).toBe(false);
  });

  it('interrupts an in-flight wait immediately on cancel', async () => {
    const gate = new Promise<void>(() => { /* never resolves on its own */ });
    const runner = createWorkflowRunner({
      runtime: { execute: async () => ({ success: true, content: '' }) },
      sleep: () => gate,
    });

    const promise = runner.run(
      def([step({ id: 'a', type: 'trigger' }), step({ id: 'b', type: 'wait', config: { duration: 30, unit: 'seconds' } })]),
      'run-wait'
    );
    for (let i = 0; i < 50 && runner.getRun('run-wait')?.currentStepId !== 'b'; i += 1) {
      await new Promise((r) => setTimeout(r, 1));
    }
    expect(runner.getRun('run-wait')?.currentStepId).toBe('b');

    expect(runner.cancel('run-wait')).toBe(true);
    const state = await promise;
    expect(state.status).toBe('cancelled');
    expect(state.nodeStates.b).toBe('cancelled');
  });

  it('interrupts an in-flight action immediately on cancel', async () => {
    const hanging = new Promise<{ success: boolean; content: string }>(() => { /* never settles */ });
    const runner = createWorkflowRunner({
      runtime: { execute: () => hanging },
      ...noSleep,
    });

    const promise = runner.run(def([step({ id: 'a', type: 'action' })]), 'run-act');
    for (let i = 0; i < 50 && runner.getRun('run-act')?.currentStepId !== 'a'; i += 1) {
      await new Promise((r) => setTimeout(r, 1));
    }
    expect(runner.getRun('run-act')?.currentStepId).toBe('a');

    runner.cancel('run-act');
    const state = await promise;
    expect(state.status).toBe('cancelled');
    expect(state.nodeStates.a).toBe('cancelled');
  });
});
