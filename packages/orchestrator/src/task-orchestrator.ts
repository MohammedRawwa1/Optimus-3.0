/**
 * Task Orchestrator — Adapted from ruflo-main/v3/coordination/task-orchestrator
 *
 * Manages task creation, assignment, execution, and result collection
 * across the agent swarm with priority queuing and retry logic.
 */

import {
  TaskId,
  TaskDefinition,
  TaskResult,
  TaskPriority,
  TaskStatus,
  AgentId,
  Result,
  success,
  failure,
  TaskError,
  globalEventBus,
  EventBus,
} from '@optimus/core';
import { AgentRegistry } from './agent-registry.js';
import { RecoveryCheckpointManager } from './resilience.js';

export interface TaskOrchestratorMetrics {
  totalCreated: number;
  totalCompleted: number;
  totalFailed: number;
  totalCancelled: number;
  averageWaitTime: number;
  averageExecutionTime: number;
  queueDepth: number;
}

export class TaskOrchestrator {
  private tasks: Map<TaskId, TaskDefinition> = new Map();
  private results: Map<TaskId, TaskResult> = new Map();
  private queues: Map<TaskPriority, TaskId[]> = new Map();
  private assignments: Map<TaskId, AgentId> = new Map();
  private waitTimes: Map<TaskId, number> = new Map();
  private executionTimes: Map<TaskId, number> = new Map();
  private taskStatuses: Map<TaskId, TaskStatus> = new Map();
  private agentRegistry: AgentRegistry;

  private metrics: TaskOrchestratorMetrics = {
    totalCreated: 0,
    totalCompleted: 0,
    totalFailed: 0,
    totalCancelled: 0,
    averageWaitTime: 0,
    averageExecutionTime: 0,
    queueDepth: 0,
  };

  private checkpointManager: RecoveryCheckpointManager;
  private maxRetryBudget = 5;
  private retryCounts: Map<TaskId, number> = new Map();

  constructor(agentRegistry: AgentRegistry) {
    this.agentRegistry = agentRegistry;
    this.queues.set('critical', []);
    this.queues.set('high', []);
    this.queues.set('normal', []);
    this.queues.set('low', []);
    this.checkpointManager = new RecoveryCheckpointManager();
  }

  /**
   * Create a new task and add it to the queue
   */
  async createTask(definition: Omit<TaskDefinition, 'id' | 'createdAt'>): Promise<Result<TaskDefinition>> {
    const id = `task-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    const task: TaskDefinition = {
      ...definition,
      id,
      createdAt: new Date().toISOString(),
    };

    this.tasks.set(id, task);
    this.taskStatuses.set(id, 'pending');
    this.queues.get(task.priority)?.push(id);
    this.setTaskQueued(id);
    this.metrics.totalCreated++;
    this.metrics.queueDepth = this.getTotalQueueDepth();

    await globalEventBus.emit(
      EventBus.createEvent('task:created', 'task-orchestrator', {
        taskId: id,
        type: task.type,
        priority: task.priority,
      })
    );

    return success(task);
  }

  /**
   * Assign the next available task to a suitable agent
   */
  async assignNextTask(): Promise<Result<{ task: TaskDefinition; agentId: AgentId } | null>> {
    const task = this.dequeueNextTask();
    if (!task) {
      return success(null);
    }

    const agent = this.selectAgentForTask(task);
    if (!agent) {
      // Re-queue the task
      this.queues.get(task.priority)?.unshift(task.id);
      return success(null);
    }

    task.assignedAgent = agent.id;
    this.taskStatuses.set(task.id, 'assigned');
    this.assignments.set(task.id, agent.id);
    this.waitTimes.set(task.id, Date.now());
    await this.setTaskRunning(task.id);

    await this.agentRegistry.updateStatus(agent.id, 'busy');
    await globalEventBus.emit(
      EventBus.createEvent('task:assigned', 'task-orchestrator', {
        taskId: task.id,
        agentId: agent.id,
      })
    );

    return success({ task, agentId: agent.id });
  }

  /**
   * Mark a task as completed with results
   */
  async completeTask(taskId: TaskId, result: TaskResult): Promise<Result<void>> {
    const task = this.tasks.get(taskId);
    if (!task) {
      return failure(new TaskError(`Task ${taskId} not found`, taskId));
    }

    this.results.set(taskId, result);
    this.taskStatuses.set(taskId, 'completed');
    this.metrics.totalCompleted++;

    // Save recovery checkpoint on successful completion
    this.checkpointManager.saveCheckpoint(
      `task-${taskId}`,
      {
        taskId,
        status: 'completed',
        result,
        agentId: this.assignments.get(taskId),
      },
      { type: 'task-completion' }
    );

    // Clear retry budget on success
    this.retryCounts.delete(taskId);

    const waitTime = this.waitTimes.get(taskId);
    if (waitTime) {
      this.metrics.averageWaitTime =
        (this.metrics.averageWaitTime * (this.metrics.totalCompleted - 1) + (Date.now() - waitTime)) /
        this.metrics.totalCompleted;
    }

    const execTime = result.metrics.executionTime;
    this.metrics.averageExecutionTime =
      (this.metrics.averageExecutionTime * (this.metrics.totalCompleted - 1) + execTime) /
      this.metrics.totalCompleted;

    // Release agent
    const agentId = this.assignments.get(taskId);
    if (agentId) {
      this.agentRegistry.updateAgentMetrics(agentId, execTime, true);
      await this.agentRegistry.updateStatus(agentId, 'idle');
    }

    await globalEventBus.emit(
      EventBus.createEvent('task:completed', 'task-orchestrator', {
        taskId,
        result: result.output,
        executionTime: execTime,
      })
    );

    return success(undefined);
  }

  /**
   * Mark a task as failed
   */
  async failTask(taskId: TaskId, error: string): Promise<Result<void>> {
    const task = this.tasks.get(taskId);
    if (!task) {
      return failure(new TaskError(`Task ${taskId} not found`, taskId));
    }

    // Calculate retry budget: base from config + per-task budget
    const maxRetries = task.timeout > 0 ? Math.min(task.timeout / 10000, 3) : 3;
    const retryCount = (task.metadata?.retryCount as number) ?? 0;
    const totalRetries = this.retryCounts.get(taskId) ?? 0;

    // Check retry budget — prevent infinite retry loops
    if (totalRetries >= this.maxRetryBudget) {
      // Retry budget exhausted — fail permanently
      this.taskStatuses.set(taskId, 'failed');
      this.metrics.totalFailed++;
      // ... continue to fail handling below
    } else if (retryCount < maxRetries) {
      // Retry with exponential backoff
      const retryDelay = Math.min(1000 * Math.pow(2, retryCount), 30000);
      task.metadata = { ...task.metadata, retryCount: retryCount + 1, retryDelay };
      this.retryCounts.set(taskId, (totalRetries) + 1);

      // Save checkpoint before retrying
      this.checkpointManager.saveCheckpoint(
        `task-${taskId}`,
        {
          taskId,
          retryCount: retryCount + 1,
          status: 'retrying',
          delay: retryDelay,
        },
        { type: 'task-retry' }
      );

      // Re-queue with delayed execution
      setTimeout(() => {
        this.queues.get(task.priority)?.push(taskId);
        globalEventBus.emit(
          EventBus.createEvent('task:queued', 'task-orchestrator', {
            taskId,
            retryCount: retryCount + 1,
            delayMs: retryDelay,
          })
        );
      }, retryDelay);
      return success(undefined);
    }

    this.taskStatuses.set(taskId, 'failed');
    this.metrics.totalFailed++;

    // Store failed result for querying
    this.results.set(taskId, {
      taskId,
      status: 'failed',
      output: {},
      error,
      startedAt: task.createdAt,
      completedAt: new Date().toISOString(),
      metrics: { executionTime: Date.now() - (this.waitTimes.get(taskId) ?? Date.now()) },
    });

    const agentId = this.assignments.get(taskId);
    if (agentId) {
      this.agentRegistry.updateAgentMetrics(agentId, 0, false);
      await this.agentRegistry.updateStatus(agentId, 'idle');
    }

    await globalEventBus.emit(
      EventBus.createEvent('task:failed', 'task-orchestrator', {
        taskId,
        error,
        retryCount,
      })
    );

    return success(undefined);
  }

  /**
   * Cancel a task
   */
  async cancelTask(taskId: TaskId): Promise<Result<void>> {
    const task = this.tasks.get(taskId);
    if (!task) {
      return failure(new TaskError(`Task ${taskId} not found`, taskId));
    }

    // Remove from queue
    for (const queue of this.queues.values()) {
      const idx = queue.indexOf(taskId);
      if (idx !== -1) {
        queue.splice(idx, 1);
      }
    }

    this.taskStatuses.set(taskId, 'cancelled');
    this.metrics.totalCancelled++;

    await globalEventBus.emit(
      EventBus.createEvent('task:cancelled', 'task-orchestrator', { taskId })
    );

    return success(undefined);
  }

  /**
   * Get task result
   */
  getTaskResult(taskId: TaskId): TaskResult | undefined {
    return this.results.get(taskId);
  }

  /**
   * Get task definition
   */
  getTask(taskId: TaskId): TaskDefinition | undefined {
    return this.tasks.get(taskId);
  }

  /**
   * Get the status of a specific task
   */
  getTaskStatus(taskId: TaskId): TaskStatus | undefined {
    return this.taskStatuses.get(taskId);
  }

  /**
   * Set a task as queued (after being enqueued)
   */
  setTaskQueued(taskId: TaskId): void {
    this.taskStatuses.set(taskId, 'queued');
    globalEventBus.emit(
      EventBus.createEvent('task:queued', 'task-orchestrator', { taskId })
    );
  }

  /**
   * Set a task as running (after assignment confirmed)
   */
  async setTaskRunning(taskId: TaskId): Promise<void> {
    this.taskStatuses.set(taskId, 'running');
    await globalEventBus.emit(
      EventBus.createEvent('task:started', 'task-orchestrator', { taskId })
    );
  }

  /**
   * List all tasks with optional status filter
   */
  listTasks(status?: TaskStatus): TaskDefinition[] {
    const all = Array.from(this.tasks.values());
    if (status) {
      return all.filter((t) => {
        const taskStatus = this.taskStatuses.get(t.id);
        return taskStatus === status;
      });
    }
    return all;
  }

  /**
   * Get orchestrator metrics
   */
  getMetrics(): TaskOrchestratorMetrics {
    return {
      ...this.metrics,
      queueDepth: this.getTotalQueueDepth(),
    };
  }

  /**
   * Reset the orchestrator
   */
  reset(): void {
    this.tasks.clear();
    this.results.clear();
    this.queues.forEach((q) => (q.length = 0));
    this.assignments.clear();
    this.waitTimes.clear();
    this.executionTimes.clear();
    this.retryCounts.clear();
    this.metrics = {
      totalCreated: 0,
      totalCompleted: 0,
      totalFailed: 0,
      totalCancelled: 0,
      averageWaitTime: 0,
      averageExecutionTime: 0,
      queueDepth: 0,
    };
  }

  /** Get the recovery checkpoint manager */
  getCheckpointManager(): RecoveryCheckpointManager {
    return this.checkpointManager;
  }

  /** Get retry budget for a task */
  getRetryBudget(taskId: TaskId): { used: number; max: number; remaining: number } {
    const used = this.retryCounts.get(taskId) ?? 0;
    return { used, max: this.maxRetryBudget, remaining: this.maxRetryBudget - used };
  }

  /** Set retry budget for all tasks */
  setRetryBudget(budget: number): void {
    this.maxRetryBudget = budget;
  }

  // --- Private Helpers ---

  private dequeueNextTask(): TaskDefinition | undefined {
    const priorities: TaskPriority[] = ['critical', 'high', 'normal', 'low'];
    for (const priority of priorities) {
      const queue = this.queues.get(priority);
      if (queue && queue.length > 0) {
        const taskId = queue.shift()!;
        const task = this.tasks.get(taskId);
        if (task) return task;
      }
    }
    return undefined;
  }

  private selectAgentForTask(task: TaskDefinition) {
    const availableAgents = this.agentRegistry
      .listAgents('idle')
      .filter((agent) => {
        const def = this.agentRegistry.getDefinition(agent.id);
        if (!def) return false;
        // Check capability match
        return task.requiredCapabilities.every((cap) =>
          def.capabilities.some((c) => c.name === cap)
        );
      });

    if (availableAgents.length === 0) return undefined;

    // Select agent with fewest completed tasks (simplest load balancing)
    return availableAgents.sort(
      (a, b) => a.metrics.tasksCompleted - b.metrics.tasksCompleted
    )[0];
  }

  private getTotalQueueDepth(): number {
    return this.queues.get('critical')!.length +
      this.queues.get('high')!.length +
      this.queues.get('normal')!.length +
      this.queues.get('low')!.length;
  }
}

export function createTaskOrchestrator(agentRegistry: AgentRegistry): TaskOrchestrator {
  return new TaskOrchestrator(agentRegistry);
}
