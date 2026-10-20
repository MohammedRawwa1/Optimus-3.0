import { describe, it, expect } from 'vitest';
import { stepsToDag, validateWorkflow, type WorkflowDefinition, type WorkflowStep } from './workflow-model.js';

function step(over: Partial<WorkflowStep> & { id: string }): WorkflowStep {
  return { type: 'action', label: 'Do it', description: '', config: {}, x: 0, y: 0, ...over };
}

function def(steps: WorkflowStep[], over: Partial<WorkflowDefinition> = {}): WorkflowDefinition {
  return { id: 'wf', name: 'Test', description: '', status: 'idle', lastRun: 'Never', trigger: 'Manual', steps, ...over };
}

describe('stepsToDag', () => {
  it('produces linear edges and maps step types to node types', () => {
    const dag = stepsToDag(
      def([step({ id: 'a', type: 'trigger' }), step({ id: 'b', type: 'condition' }), step({ id: 'c', type: 'subflow' })])
    );
    expect(dag.nodes.map((n) => n.type)).toEqual(['task', 'condition', 'subworkflow']);
    expect(dag.edges.map((e) => `${e.from}->${e.to}`)).toEqual(['a->b', 'b->c']);
    // A condition gates the edge that follows it.
    expect(dag.edges[1].condition).toBe('success');
    expect(dag.nodes[0].metadata).toMatchObject({ stepType: 'trigger' });
  });
});

describe('validateWorkflow', () => {
  it('accepts a linear workflow and returns a real plan', () => {
    const result = validateWorkflow(
      def([step({ id: 'a', type: 'trigger' }), step({ id: 'b' }), step({ id: 'c' })])
    );
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.plan?.stages).toEqual([['a'], ['b'], ['c']]);
    expect(result.plan?.criticalPath).toEqual(['a', 'b', 'c']);
    expect(result.plan?.parallelizable).toBe(false);
  });

  it('flags duplicate node ids as an error', () => {
    const result = validateWorkflow(def([step({ id: 'a', type: 'trigger' }), step({ id: 'a' })]));
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('Duplicate node ID'))).toBe(true);
  });

  it('requires steps and non-empty labels', () => {
    expect(validateWorkflow(def([])).valid).toBe(false);
    const blank = validateWorkflow(def([step({ id: 'a', type: 'trigger', label: '  ' })]));
    expect(blank.errors.some((e) => e.includes('empty label'))).toBe(true);
  });

  it('warns (not errors) about a missing trigger and a disconnected single step', () => {
    const result = validateWorkflow(def([step({ id: 'a' })]));
    expect(result.warnings.some((w) => w.includes('No trigger step'))).toBe(true);
    expect(result.warnings.some((w) => w.startsWith('Disconnected'))).toBe(true);
    expect(result.errors).toEqual([]);
  });
});
