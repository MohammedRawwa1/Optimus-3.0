/**
 * BatchExecutor — Rate-Limited Batch Execution Engine
 *
 * Executes batches of identical tasks with per-provider rate limiting,
 * configurable batch sizes, concurrency control, and cost tracking.
 *
 * Used when the MetaPlanner detects a 'batch' strategy — all tasks
 * are the same type and can be processed with rate-limited parallel execution.
 *
 * Key differences from FanOutDispatcher:
 * - All tasks are IDENTICAL (same type, same model)
 * - Rate limiting is stricter (same provider for all tasks)
 * - Concurrency is reducer (designed for 100+ not 300+)
 * - Supports dynamic batch expansion based on results
 *
 * Adapted from:
 * - UPGRADE-PLAN-2026.md Section 3, Phase 2.2
 * - FanOutDispatcher pattern (slimmed for batch-specific behavior)
 */

import {
  EventBus,
  globalEventBus,
} from '@optimus/core';
import { AgentRegistry } from './agent-registry.js';
import { ProviderExecutor, ModelRouter } from './providers.js';
import { CostController } from './cost-governance.js';
import { FanOutDispatcher, type FanOutTask, type FanOutResult, type FanOutMetrics } from './fan-out-dispatcher.js';

// =============================================================================
// Types
// =============================================================================

export interface BatchConfig {
  /** Number of tasks to execute in each batch window */
  batchSize: number;
  /** Max concurrent executions (shared across all batches) */
  maxConcurrency: number;
  /** Max concurrent executions per provider (e.g., 50) */
  maxConcurrencyPerProvider: number;
  /** Max retry attempts per task */
  retryAttempts: number;
  /** Per-task timeout in ms */
  timeout: number;
  /** Minimum delay between batches (ms) — for rate limiting */
  interBatchDelayMs: number;
  /** Enable cost governance */
  enableCostGovernance: boolean;
  /** Enable checkpointing */
  enableCheckpointing: boolean;
  /** Emit progress events */
  emitEvents: boolean;
}

export interface BatchTask {
  id: string;
  type: string;
  input: Record<string, unknown>;
  provider: string;
  model: string;
  priority: 'critical' | 'high' | 'normal' | 'low';
  estimatedCost?: number;
  assignedAgent?: string;
}

export interface BatchSummary {
  batchId: string;
  taskType: string;
  totalTasks: number;
  completed: number;
  failed: number;
  skipped: number;
  totalExecutionTimeMs: number;
  averageExecutionTimeMs: number;
  totalCost: number;
  throughputPerSecond: number;
  startedAt: number;
  completedAt: number;
}

export interface BatchExecutionResult {
  /** Per-task results */
  results: Map<string, FanOutResult>;
  /** Batch-level summary */
  summary: BatchSummary;
  /** All batch summaries (if multiple batches were run) */
  batchSummaries: BatchSummary[];
}

export interface BatchMetrics {
  totalBatchesExecuted: number;
  totalTasksProcessed: number;
  totalTasksCompleted: number;
  totalTasksFailed: number;
  totalTasksSkipped: number;
  averageBatchSize: number;
  averageBatchExecutionTime: number;
  averageThroughputPerSecond: number;
  totalCost: number;
}

// =============================================================================
// Default Config
// =============================================================================

const DEFAULT_BATCH_CONFIG: BatchConfig = {
  batchSize: 20,
  maxConcurrency: 100,
  maxConcurrencyPerProvider: 25,
  retryAttempts: 3,
  timeout: 60000,
  interBatchDelayMs: 200,
  enableCostGovernance: true,
  enableCheckpointing: false,
  emitEvents: true,
};

// =============================================================================
// Batch Executor
// =============================================================================

export class BatchExecutor {
  private config: BatchConfig;
  private dispatcher: FanOutDispatcher;
  private providerExecutor: ProviderExecutor;
  private costController?: CostController;

  /** Batch execution history */
  private batchHistory: BatchSummary[] = [];

  constructor(
    agentRegistry: AgentRegistry,
    providerExecutor: ProviderExecutor,
    config?: Partial<BatchConfig>,
    costController?: CostController
  ) {
    this.providerExecutor = providerExecutor;
    this.costController = costController;
    this.config = { ...DEFAULT_BATCH_CONFIG, ...config };

    // Create an internal FanOutDispatcher for actual parallel execution
    this.dispatcher = new FanOutDispatcher(
      agentRegistry,
      providerExecutor,
      {
        maxConcurrency: this.config.maxConcurrency,
        maxConcurrencyPerProvider: this.config.maxConcurrencyPerProvider,
        retryAttempts: this.config.retryAttempts,
        timeout: this.config.timeout,
        enableCostGovernance: this.config.enableCostGovernance,
        enableCheckpointing: this.config.enableCheckpointing,
        batchSize: this.config.batchSize,
        emitEvents: this.config.emitEvents,
      },
      costController
    );
  }

  /**
   * Update configuration at runtime
   */
  updateConfig(update: Partial<BatchConfig>): void {
    this.config = { ...this.config, ...update };
    this.dispatcher.updateConfig({
      maxConcurrency: this.config.maxConcurrency,
      maxConcurrencyPerProvider: this.config.maxConcurrencyPerProvider,
      retryAttempts: this.config.retryAttempts,
      timeout: this.config.timeout,
      enableCostGovernance: this.config.enableCostGovernance,
      enableCheckpointing: this.config.enableCheckpointing,
      batchSize: this.config.batchSize,
      emitEvents: this.config.emitEvents,
    });
  }

  /**
   * Execute a batch of identical tasks with rate limiting.
   * Tasks are split into sub-batches and executed with an inter-batch delay
   * to avoid overwhelming the provider.
   */
  async executeBatch(tasks: BatchTask[]): Promise<BatchExecutionResult> {
    const batchId = `batch-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const startedAt = Date.now();
    const batchSummaries: BatchSummary[] = [];

    await this.emitEvent('batch:started', {
      batchId,
      totalTasks: tasks.length,
      taskType: tasks[0]?.type || 'unknown',
      config: this.config,
    });

    // Split tasks into sub-batches
    const subBatches = this.chunk(tasks, this.config.batchSize);
    const allResults = new Map<string, FanOutResult>();

    for (let i = 0; i < subBatches.length; i++) {
      const subBatch = subBatches[i];

      await this.emitEvent('batch:sub-batch', {
        batchId,
        subBatchIndex: i,
        totalSubBatches: subBatches.length,
        subBatchSize: subBatch.length,
      });

      // Convert BatchTasks to FanOutTasks and dispatch
      const fanOutTasks: FanOutTask[] = subBatch.map(t => ({
        id: t.id,
        type: t.type,
        input: t.input,
        provider: t.provider,
        model: t.model,
        priority: t.priority,
        estimatedCost: t.estimatedCost,
        assignedAgent: t.assignedAgent,
      }));

      const subBatchResults = await this.dispatcher.dispatchAll(fanOutTasks);

      // Merge results
      for (const [taskId, result] of subBatchResults) {
        allResults.set(taskId, result);
      }

      // Generate sub-batch summary
      const completed = Array.from(subBatchResults.values())
        .filter(r => r.status === 'completed').length;
      const failed = Array.from(subBatchResults.values())
        .filter(r => r.status === 'failed').length;

      batchSummaries.push({
        batchId: `${batchId}-sub-${i}`,
        taskType: subBatch[0]?.type || 'unknown',
        totalTasks: subBatch.length,
        completed,
        failed,
        skipped: subBatch.length - completed - failed,
        totalExecutionTimeMs: 0,
        averageExecutionTimeMs: 0,
        totalCost: Array.from(subBatchResults.values())
          .reduce((sum, r) => sum + r.cost, 0),
        throughputPerSecond: 0,
        startedAt: Date.now(),
        completedAt: Date.now(),
      });

      // Inter-batch delay for rate limiting (skip after last batch)
      if (i < subBatches.length - 1 && this.config.interBatchDelayMs > 0) {
        await this.sleep(this.config.interBatchDelayMs);
      }
    }

    const completedAt = Date.now();
    const totalDuration = completedAt - startedAt;

    // Generate overall summary
    const completed = Array.from(allResults.values())
      .filter(r => r.status === 'completed').length;
    const failed = Array.from(allResults.values())
      .filter(r => r.status === 'failed').length;
    const skipped = Array.from(allResults.values())
      .filter(r => r.status === 'skipped').length;

    const summary: BatchSummary = {
      batchId,
      taskType: tasks[0]?.type || 'unknown',
      totalTasks: tasks.length,
      completed,
      failed,
      skipped,
      totalExecutionTimeMs: totalDuration,
      averageExecutionTimeMs: completed > 0 ? totalDuration / completed : 0,
      totalCost: Array.from(allResults.values())
        .reduce((sum, r) => sum + r.cost, 0),
      throughputPerSecond: totalDuration > 0
        ? (completed / (totalDuration / 1000))
        : 0,
      startedAt,
      completedAt,
    };

    this.batchHistory.push(summary);

    await this.emitEvent('batch:completed', {
      batchId,
      totalTasks: tasks.length,
      completed,
      failed,
      skipped,
      totalCost: summary.totalCost,
      throughputPerSecond: summary.throughputPerSecond,
      durationMs: totalDuration,
    });

    return {
      results: allResults,
      summary,
      batchSummaries,
    };
  }

  /**
   * Execute a single task within a batch context.
   * Useful for tasks that need sequential execution within a batch.
   */
  async executeSingle(task: BatchTask): Promise<FanOutResult> {
    const fanOutTask: FanOutTask = {
      id: task.id,
      type: task.type,
      input: task.input,
      provider: task.provider,
      model: task.model,
      priority: task.priority,
      estimatedCost: task.estimatedCost,
      assignedAgent: task.assignedAgent,
    };

    return this.dispatcher.executeSingle(fanOutTask);
  }

  /**
   * Abort all running batch executions
   */
  abort(): void {
    this.dispatcher.abort();
  }

  /**
   * Get batch execution metrics
   */
  getMetrics(): BatchMetrics {
    const totalBatches = this.batchHistory.length;
    if (totalBatches === 0) {
      return {
        totalBatchesExecuted: 0,
        totalTasksProcessed: 0,
        totalTasksCompleted: 0,
        totalTasksFailed: 0,
        totalTasksSkipped: 0,
        averageBatchSize: 0,
        averageBatchExecutionTime: 0,
        averageThroughputPerSecond: 0,
        totalCost: 0,
      };
    }

    const totalTasks = this.batchHistory.reduce((s, b) => s + b.totalTasks, 0);
    const totalCompleted = this.batchHistory.reduce((s, b) => s + b.completed, 0);
    const totalFailed = this.batchHistory.reduce((s, b) => s + b.failed, 0);
    const totalSkipped = this.batchHistory.reduce((s, b) => s + b.skipped, 0);
    const totalCost = this.batchHistory.reduce((s, b) => s + b.totalCost, 0);
    const totalDuration = this.batchHistory.reduce((s, b) => s + b.totalExecutionTimeMs, 0);
    const totalThroughput = this.batchHistory.reduce((s, b) => s + b.throughputPerSecond, 0);

    return {
      totalBatchesExecuted: totalBatches,
      totalTasksProcessed: totalTasks,
      totalTasksCompleted: totalCompleted,
      totalTasksFailed: totalFailed,
      totalTasksSkipped: totalSkipped,
      averageBatchSize: totalTasks / totalBatches,
      averageBatchExecutionTime: totalDuration / totalBatches,
      averageThroughputPerSecond: totalThroughput / totalBatches,
      totalCost,
    };
  }

  /**
   * Get the batch history
   */
  getBatchHistory(): BatchSummary[] {
    return [...this.batchHistory];
  }

  /**
   * Get the underlying dispatcher metrics
   */
  getDispatcherMetrics(): FanOutMetrics {
    return this.dispatcher.metrics;
  }

  /**
   * Reset all history and metrics
   */
  reset(): void {
    this.batchHistory = [];
    this.dispatcher.reset();
  }

  // =========================================================================
  // Private
  // =========================================================================

  private async emitEvent(type: string, data: Record<string, unknown>): Promise<void> {
    if (!this.config.emitEvents) return;
    try {
      await globalEventBus.emit(
        EventBus.createEvent(type as any, 'batch-executor', data)
      );
    } catch {
      // Best-effort
    }
  }

  private chunk<T>(arr: T[], size: number): T[][] {
    const chunks: T[][] = [];
    for (let i = 0; i < arr.length; i += size) {
      chunks.push(arr.slice(i, i + size));
    }
    return chunks;
  }

  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

// =============================================================================
// Factory
// =============================================================================

export function createBatchExecutor(
  agentRegistry: AgentRegistry,
  providerExecutor: ProviderExecutor,
  config?: Partial<BatchConfig>,
  costController?: CostController
): BatchExecutor {
  return new BatchExecutor(agentRegistry, providerExecutor, config, costController);
}
