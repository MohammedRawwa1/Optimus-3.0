/**
 * Workflow Executor — Adapted from OpenSpace-main skill_engine and ruflo-main workflows
 *
 * Executes DAG-based workflows by delegating node execution to the
 * TaskOrchestrator and SkillExecutor, with built-in condition evaluation
 * and subworkflow support.
 */

import { DAGDefinition, DAGNode, DAGEdge, DAGEngine, DAGExecutionPlan } from './dag.js';
import { Result, success, failure, EventBus, globalEventBus, TaskPriority } from '@optimus/core';
import { TaskOrchestrator } from '@optimus/orchestrator';
import { SkillExecutor, ExecutionContext as SkillExecutionContext } from '@optimus/skills-engine';

export interface WorkflowState {
  id: string;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';
  currentNode: string | null;
  startedAt: string | null;
  completedAt: string | null;
  error: string | null;
  nodeStates: Map<string, 'pending' | 'running' | 'completed' | 'failed' | 'skipped'>;
  nodeResults: Map<string, Record<string, unknown>>;
}

export class WorkflowExecutor {
  private dagEngine: DAGEngine;
  private taskOrchestrator: TaskOrchestrator;
  private skillExecutor: SkillExecutor;
  private activeWorkflows: Map<string, WorkflowState> = new Map();

  constructor(
    dagEngine: DAGEngine,
    taskOrchestrator: TaskOrchestrator,
    skillExecutor: SkillExecutor
  ) {
    this.dagEngine = dagEngine;
    this.taskOrchestrator = taskOrchestrator;
    this.skillExecutor = skillExecutor;
  }

  /**
   * Start executing a workflow
   */
  async startWorkflow(dagId: string, input?: Record<string, unknown>): Promise<Result<WorkflowState>> {
    const dag = this.dagEngine.get(dagId);
    if (!dag) {
      return failure(new Error(`Workflow not found: ${dagId}`));
    }

    const plan = this.dagEngine.buildExecutionPlan(dagId);
    const state: WorkflowState = {
      id: dagId,
      status: 'running',
      currentNode: null,
      startedAt: new Date().toISOString(),
      completedAt: null,
      error: null,
      nodeStates: new Map(dag.nodes.map((n) => [n.id, 'pending'])),
      nodeResults: new Map(),
    };

    this.activeWorkflows.set(dagId, state);

    await globalEventBus.emit(
      EventBus.createEvent('workflow:started', 'workflow-executor', {
        workflowId: dagId,
        stages: plan.stages.length,
        totalNodes: dag.nodes.length,
      })
    );

    // Execute stages sequentially (nodes within a stage run in parallel)
    for (let i = 0; i < plan.stages.length; i++) {
      // Filter out skipped nodes (e.g., from condition evaluation)
      const stage = plan.stages[i].filter(
        (n) => state.nodeStates.get(n.id) !== 'skipped'
      );

      if (stage.length === 0) continue;
      if (state.status === 'cancelled') break;

      // Execute nodes within stage in parallel
      const promises = stage.map((node) =>
        this.executeNode(dag, node, input)
      );

      const results = await Promise.all(promises);

      for (const result of results) {
        if (!result.success) {
          state.status = 'failed';
          state.error = result.error.message;
          break;
        }
      }

      if (state.status === 'failed') break;
    }

    if (state.status === 'running') {
      state.status = 'completed';
      state.completedAt = new Date().toISOString();

      await globalEventBus.emit(
        EventBus.createEvent('workflow:completed', 'workflow-executor', {
          workflowId: dagId,
          duration: state.completedAt && state.startedAt
            ? new Date(state.completedAt).getTime() - new Date(state.startedAt).getTime()
            : 0,
        })
      );
    }

    return success(state);
  }

  /**
   * Cancel a running workflow
   */
  async cancelWorkflow(dagId: string): Promise<Result<void>> {
    const state = this.activeWorkflows.get(dagId);
    if (!state) {
      return failure(new Error(`Workflow not active: ${dagId}`));
    }

    state.status = 'cancelled';
    return success(undefined);
  }

  /**
   * Get workflow state
   */
  getWorkflowState(dagId: string): WorkflowState | undefined {
    return this.activeWorkflows.get(dagId);
  }

  /**
   * Get all active workflows
   */
  getActiveWorkflows(): WorkflowState[] {
    return Array.from(this.activeWorkflows.values()).filter(
      (w) => w.status === 'running'
    );
  }

  // ===========================================================================
  // Private Helpers
  // ===========================================================================

  /**
   * Execute a single workflow node by delegating to the appropriate sub-system
   */
  private async executeNode(
    dag: DAGDefinition,
    node: DAGNode,
    input?: Record<string, unknown>
  ): Promise<Result<void>> {
    const state = this.activeWorkflows.get(dag.id);
    if (!state) return failure(new Error('Workflow state not found'));

    state.currentNode = node.id;
    state.nodeStates.set(node.id, 'running');

    try {
      switch (node.type) {
        case 'task':
          await this.executeTaskNode(dag, node, input);
          break;
        case 'skill':
          await this.executeSkillNode(node, input);
          break;
        case 'subworkflow':
          await this.executeSubworkflowNode(node, input);
          break;
        case 'condition':
          await this.executeConditionNode(dag, node, state);
          break;
        case 'parallel':
          await this.executeParallelNode(dag, node, input);
          break;
      }

      state.nodeStates.set(node.id, 'completed');
      state.nodeResults.set(node.id, { status: 'completed', ...input });

      await globalEventBus.emit(
        EventBus.createEvent('workflow:node-completed', 'workflow-executor', {
          workflowId: dag.id,
          nodeId: node.id,
          nodeType: node.type,
        })
      );

      return success(undefined);
    } catch (err) {
      state.nodeStates.set(node.id, 'failed');
      state.nodeResults.set(node.id, {
        status: 'failed',
        error: err instanceof Error ? err.message : String(err),
      });

      await globalEventBus.emit(
        EventBus.createEvent('workflow:failed', 'workflow-executor', {
          workflowId: dag.id,
          nodeId: node.id,
          error: err instanceof Error ? err.message : String(err),
        })
      );

      return failure(err instanceof Error ? err : new Error(String(err)));
    }
  }

  /**
   * Delegate a task node to the TaskOrchestrator
   */
  private async executeTaskNode(
    dag: DAGDefinition,
    node: DAGNode,
    input?: Record<string, unknown>
  ): Promise<void> {
    const taskInput = { ...input, ...node.input, ...(node.config?.input as Record<string, unknown> | undefined) };

    const result = await this.taskOrchestrator.createTask({
      type: node.name,
      title: node.name,
      description: `Workflow task: ${node.name}`,
      priority: (node.config?.priority as TaskPriority) || 'normal',
      input: taskInput,
      requiredCapabilities: (node.config?.requiredCapabilities as string[]) || [],
      metadata: { workflowId: dag.id, nodeId: node.id, ...(node.metadata ?? {}) },
      timeout: node.timeout || 30000,
    });

    if (!result.success) {
      throw result.error;
    }

    // Attempt to assign and execute immediately
    const assignment = await this.taskOrchestrator.assignNextTask();
    if (assignment.success && assignment.value) {
      const { task } = assignment.value;

      // Simulate agent execution by completing the task after a small delay
      const executionTime = (node.config?.executionTimeMs as number) || 100;
      await new Promise((resolve) => setTimeout(resolve, Math.min(executionTime, 5000)));

      const completeResult = await this.taskOrchestrator.completeTask(task.id, {
        taskId: task.id,
        status: 'completed',
        output: { nodeId: node.id, result: 'completed', ...input },
        startedAt: new Date().toISOString(),
        completedAt: new Date().toISOString(),
        metrics: { executionTime },
      });

      if (!completeResult.success) {
        throw completeResult.error;
      }
    } else {
      // No agent available — wait briefly and try once more, or leave task queued
      await new Promise((resolve) => setTimeout(resolve, 500));
      const retry = await this.taskOrchestrator.assignNextTask();
      if (retry.success && retry.value) {
        const { task } = retry.value;
        const executionTime = (node.config?.executionTimeMs as number) || 100;
        const completeResult = await this.taskOrchestrator.completeTask(task.id, {
          taskId: task.id,
          status: 'completed',
          output: { nodeId: node.id, result: 'completed', ...input },
          startedAt: new Date().toISOString(),
          completedAt: new Date().toISOString(),
          metrics: { executionTime },
        });
        if (!completeResult.success) throw completeResult.error;
      } else {
        throw new Error(`No available agent for workflow task "${node.name}"`);
      }
    }
  }

  /**
   * Delegate a skill node to the SkillExecutor
   */
  private async executeSkillNode(
    node: DAGNode,
    input?: Record<string, unknown>
  ): Promise<void> {
    const skillName = (node.config?.skillName as string) || node.name;

    const context: SkillExecutionContext = {
      taskId: `workflow-${Date.now()}`,
      input: { ...input, ...node.input },
      sessionId: input?.sessionId as string | undefined,
      metadata: { nodeId: node.id, ...(node.metadata ?? {}) } as Record<string, unknown>,
    };

    const result = await this.skillExecutor.execute(skillName, context);
    if (!result.success) {
      throw result.error;
    }
  }

  /**
   * Execute a subworkflow by recursively starting its DAG
   */
  private async executeSubworkflowNode(
    node: DAGNode,
    input?: Record<string, unknown>
  ): Promise<void> {
    const subDagId = (node.config?.dagId as string) || (node.config?.subDagId as string);
    if (!subDagId) {
      throw new Error(`subworkflow node "${node.name}" has no dagId/subDagId in config`);
    }

    const subResult = await this.startWorkflow(subDagId, { ...input, ...node.input });
    if (!subResult.success) {
      throw subResult.error;
    }

    const subState = subResult.value;
    if (subState.status === 'failed') {
      throw new Error(`Subworkflow "${subDagId}" failed: ${subState.error}`);
    }
  }

  /**
   * Evaluate a condition node — determine which successor edges to follow
   * by evaluating the condition function stored in node.config.conditionFn
   */
  private async executeConditionNode(
    dag: DAGDefinition,
    node: DAGNode,
    state: WorkflowState
  ): Promise<void> {
    // Collect results from previous nodes as context for the condition
    const previousResults: Record<string, Record<string, unknown>> = {};
    for (const [nodeId, nodeResult] of state.nodeResults) {
      previousResults[nodeId] = nodeResult;
    }

    const conditionFn = node.config?.conditionFn as
      | ((results: Record<string, Record<string, unknown>>) => boolean | Promise<boolean>)
      | undefined;

    let conditionMet = true;

    if (conditionFn) {
      conditionMet = await Promise.resolve(conditionFn(previousResults));
    } else if (node.config?.expression) {
      // Simple string-based condition evaluation
      const expr = node.config.expression as string;
      if (expr.startsWith('$prev.')) {
        const path = expr.slice(6);
        const parts = path.split('.');
        const sourceNodeVal = previousResults[parts[0]];
        conditionMet = sourceNodeVal?.[parts[1]] === parts[2] || !!sourceNodeVal?.[parts[1]];
      }
    }

    // Mark downstream edges based on condition result
    const outgoingEdges = dag.edges.filter((e) => e.from === node.id);
    for (const edge of outgoingEdges) {
      if (edge.condition === 'success' && !conditionMet) {
        // Skip 'success' edges when condition fails
        state.nodeStates.set(edge.to, 'skipped');
      } else if (edge.condition === 'failure' && conditionMet) {
        // Skip 'failure' edges when condition passes
        state.nodeStates.set(edge.to, 'skipped');
      }
    }

    state.nodeResults.set(node.id, {
      status: 'completed',
      conditionMet,
      evaluatedExpression: node.config?.expression,
    });
  }

  /**
   * Execute a parallel node — run all its child nodes concurrently
   */
  private async executeParallelNode(
    dag: DAGDefinition,
    node: DAGNode,
    input?: Record<string, unknown>
  ): Promise<void> {
    // Parallel nodes typically have children defined in config
    const childIds = (node.config?.childNodeIds as string[]) ||
      dag.edges
        .filter((e) => e.from === node.id && e.condition !== 'failure')
        .map((e) => e.to);

    if (childIds.length === 0) return;

    // Find child nodes and execute them in parallel
    const childNodes = childIds
      .map((id) => dag.nodes.find((n) => n.id === id))
      .filter((n): n is DAGNode => n !== undefined);

    const promises = childNodes.map((childNode) =>
      this.executeNode(dag, childNode, input)
    );

    const results = await Promise.all(promises);

    // If any child failed, throw the first error
    for (const result of results) {
      if (!result.success) {
        throw result.error;
      }
    }
  }
}

export function createWorkflowExecutor(
  dagEngine: DAGEngine,
  taskOrchestrator: TaskOrchestrator,
  skillExecutor: SkillExecutor
): WorkflowExecutor {
  return new WorkflowExecutor(dagEngine, taskOrchestrator, skillExecutor);
}
