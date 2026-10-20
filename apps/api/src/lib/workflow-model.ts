// =============================================================================
// Optimus 3.0 — Workflow model
// =============================================================================
//
// The builder canvas works with a linear list of typed steps. The platform's
// `@optimus/workflow-engine` speaks DAG (nodes + edges). This module is the one
// translation point, plus real validation: cycle detection, dangling edges,
// duplicate ids, reachability, and an execution plan (stages + critical path).

import {
  DAGEngine,
  type DAGDefinition,
  type DAGEdge,
  type DAGNode,
} from '@optimus/workflow-engine';

export type StepType = 'trigger' | 'action' | 'condition' | 'wait' | 'notification' | 'subflow';

export interface WorkflowStep {
  id: string;
  type: StepType;
  label: string;
  description: string;
  config: Record<string, string | number | boolean>;
  x: number;
  y: number;
}

export interface WorkflowDefinition {
  id: string;
  name: string;
  description: string;
  steps: WorkflowStep[];
  status: 'active' | 'idle' | 'paused';
  lastRun: string;
  trigger: string;
}

export interface WorkflowPlan {
  stages: string[][];
  criticalPath: string[];
  parallelizable: boolean;
  estimatedDurationMs: number;
}

export interface WorkflowValidation {
  valid: boolean;
  errors: string[];
  warnings: string[];
  plan: WorkflowPlan | null;
}

const STEP_TO_NODE: Record<StepType, DAGNode['type']> = {
  trigger: 'task',
  action: 'task',
  condition: 'condition',
  wait: 'task',
  notification: 'task',
  subflow: 'subworkflow',
};

/** Translate the canvas steps into the engine's DAG shape (linear edges). */
export function stepsToDag(def: WorkflowDefinition): DAGDefinition {
  const nodes: DAGNode[] = def.steps.map((step) => ({
    id: step.id,
    name: step.label || step.id,
    type: STEP_TO_NODE[step.type] ?? 'task',
    config: { ...step.config },
    timeout: typeof step.config.timeout === 'number' ? Number(step.config.timeout) * 1000 : undefined,
    metadata: { stepType: step.type, description: step.description },
  }));

  const edges: DAGEdge[] = [];
  for (let i = 0; i < def.steps.length - 1; i += 1) {
    edges.push({
      from: def.steps[i].id,
      to: def.steps[i + 1].id,
      // A condition gates the edge that follows it.
      condition: def.steps[i].type === 'condition' ? 'success' : 'always',
    });
  }

  return { id: def.id, name: def.name, description: def.description, nodes, edges };
}

/** Validate a definition and, when valid, produce a real execution plan. */
export function validateWorkflow(def: WorkflowDefinition): WorkflowValidation {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!def.name || def.name.trim().length === 0) errors.push('Workflow name is required');
  if (def.steps.length === 0) errors.push('Workflow has no steps');

  const triggers = def.steps.filter((s) => s.type === 'trigger');
  if (def.steps.length > 0 && triggers.length === 0) {
    warnings.push('No trigger step — the workflow can only be started manually');
  }
  if (triggers.length > 1) {
    warnings.push('Multiple trigger steps — the first is treated as the entry point');
  }
  for (const step of def.steps) {
    if (!step.label || step.label.trim().length === 0) {
      errors.push(`Step ${step.id} has an empty label`);
    }
  }

  const dag = stepsToDag(def);
  const engine = new DAGEngine();
  for (const issue of engine.validate(dag)) {
    // A single-node or entry-only graph legitimately has no edges; that is a
    // warning about reachability, not a structural error.
    if (issue.startsWith('Disconnected')) warnings.push(issue);
    else errors.push(issue);
  }

  let plan: WorkflowPlan | null = null;
  if (errors.length === 0) {
    try {
      engine.register(dag);
      const built = engine.buildExecutionPlan(dag.id);
      plan = {
        stages: built.stages.map((stage) => stage.map((n) => n.id)),
        criticalPath: built.criticalPath,
        parallelizable: built.parallelizable,
        estimatedDurationMs: built.estimatedDuration,
      };
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }

  return { valid: errors.length === 0, errors, warnings, plan };
}
