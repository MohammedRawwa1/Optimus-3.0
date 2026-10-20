/**
 * FanOutDispatcher — 300+ Agent Parallel Execution Engine
 *
 * Dispatches N independent sub-tasks across the agent pool using
 * configurable concurrency limits, per-provider rate limiting,
 * cost-aware scheduling, and optional checkpointing.
 *
 * This is the core parallelism engine of MIMO 3.0, enabling the
 * 300–500 agent fan-out pattern that competes with Kimi K2.6's
 * swarm tool.
 *
 * Three dispatch modes (matching DecomposedTask strategy):
 * - Fan-Out: All tasks independent, max parallelism (300+)
 * - Batch: Rate-limited per provider (100+)
 * - Dynamic: Adaptive based on intermediate results (50+)
 *
 * Adapted from:
 * - UPGRADE-PLAN-2026.md Section 4.2 — Fan-Out Dispatcher template
 * - Existing MetaPlanner.execute() level-by-level pattern
 * - DistributedQueue concurrency management
 */

import {
  EventBus,
  globalEventBus,
  type Result,
  success,
  failure,
} from '@optimus/core';
import { AgentRegistry } from './agent-registry.js';
import { ProviderExecutor, ModelRouter } from './providers.js';
import { CostController } from './cost-governance.js';
import { SwarmRecoveryOrchestrator, type SwarmPhase } from './checkpoint-recovery.js';
import { TokenCounter } from './token-counter.js';

// =============================================================================
// Types
// =============================================================================

export type DispatchMode = 'fan-out' | 'batch' | 'dynamic';

export interface FanOutConfig {
  /** Maximum concurrent agent executions (target: 300+) */
  maxConcurrency: number;
  /** Maximum concurrent executions per provider (e.g., 50 for Anthropic, 100 for OpenAI) */
  maxConcurrencyPerProvider: number;
  /** Max retry attempts per task */
  retryAttempts: number;
  /** Per-task timeout in ms */
  timeout: number;
  /** Enable cost governance (budget checking before dispatch) */
  enableCostGovernance: boolean;
  /** Enable checkpointing for recovery */
  enableCheckpointing: boolean;
  /** Batch size for rate-limited dispatches */
  batchSize: number;
  /** Emit progress events */
  emitEvents: boolean;
  /** Daily budget cap in USD (default: $10) */
  dailyBudgetCap: number;
}

export interface FanOutTask {
  id: string;
  type: string;
  input: Record<string, unknown>;
  provider: string;
  model: string;
  priority: 'critical' | 'high' | 'normal' | 'low';
  /** Estimated token cost for budget checking */
  estimatedCost?: number;
  /** Agent assigned to this task */
  assignedAgent?: string;
}

export interface FanOutResult {
  taskId: string;
  status: 'completed' | 'failed' | 'skipped' | 'aborted';
  output: Record<string, unknown> | null;
  error: string | null;
  executionTimeMs: number;
  cost: number;
  checkpointId: string | null;
  retriesAttempted: number;
}

export interface FanOutMetrics {
  activeCount: number;
  providerCounts: Record<string, number>;
  totalCompleted: number;
  totalFailed: number;
  totalSkipped: number;
  totalAborted: number;
  averageExecutionTime: number;
  totalCost: number;
}

// =============================================================================
// Default Config
// =============================================================================

const DEFAULT_CONFIG: FanOutConfig = {
  maxConcurrency: 300,
  maxConcurrencyPerProvider: 50,
  retryAttempts: 3,
  timeout: 60000,
  enableCostGovernance: true,
  enableCheckpointing: true,
  batchSize: 50,
  emitEvents: true,
  dailyBudgetCap: 10.0,
};

// =============================================================================
// FanOut Dispatcher
// =============================================================================

export class FanOutDispatcher {
  private config: FanOutConfig;
  private agentRegistry: AgentRegistry;
  private providerExecutor: ProviderExecutor;
  private costController?: CostController;
  private recoveryOrchestrator?: SwarmRecoveryOrchestrator;
  private tokenCounter?: TokenCounter;
  /**
   * Optional factory that builds a per-task agent runner. When set, each task
   * is executed as a full plan→act→observe agent run (with tools, memory and
   * the role's system prompt) instead of a single bare LLM completion.
   */
  private agentRunnerFactory?: (task: FanOutTask) => { run(input: string, overrides?: Record<string, unknown>): Promise<{ output: string }> };

  /** Active execution tracking */
  private activeCount = 0;
  private providerCounts: Map<string, number> = new Map();
  private results: Map<string, FanOutResult> = new Map();
  private abortController: AbortController = new AbortController();
  /** Timestamps for throughput calculation */
  private executionTimestamps: number[] = [];
  /** Accumulated execution time for average calculation */
  private totalExecutionTime = 0;
  /** Total cost accrued */
  private totalCost = 0;

  constructor(
    agentRegistry: AgentRegistry,
    providerExecutor: ProviderExecutor,
    config?: Partial<FanOutConfig>,
    costController?: CostController,
    recoveryOrchestrator?: SwarmRecoveryOrchestrator,
    tokenCounter?: TokenCounter
  ) {
    this.agentRegistry = agentRegistry;
    this.providerExecutor = providerExecutor;
    this.costController = costController;
    this.recoveryOrchestrator = recoveryOrchestrator;
    this.tokenCounter = tokenCounter;
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /**
   * Install a per-task agent runner factory. Enables real tool use for swarm
   * agents: each dispatched task becomes a plan→act→observe run rather than a
   * single completion.
   */
  setAgentRunnerFactory(
    factory: (task: FanOutTask) => { run(input: string, overrides?: Record<string, unknown>): Promise<{ output: string }> },
  ): void {
    this.agentRunnerFactory = factory;
  }

  /**
   * Update configuration at runtime
   */
  updateConfig(update: Partial<FanOutConfig>): void {
    this.config = { ...this.config, ...update };
  }

  /**
   * Dispatch all tasks in parallel, respecting concurrency limits.
   * Uses batched dispatch to control concurrency per batch.
   * Returns a Map of taskId → FanOutResult.
   */
  async dispatchAll(tasks: FanOutTask[]): Promise<Map<string, FanOutResult>> {
    this.abortController = new AbortController();
    const total = tasks.length;

    await this.emitEvent('swarm:dispatch-start', {
      totalTasks: total,
      maxConcurrency: this.config.maxConcurrency,
    });

    // Process in batches to control concurrency
    const batches = this.chunk(tasks, this.config.batchSize);

    for (const batch of batches) {
      if (this.abortController.signal.aborted) {
        // Mark remaining as aborted
        for (const task of batch) {
          this.results.set(task.id, this.makeAbortedResult(task));
        }
        break;
      }

      // Check cost budget before executing batch
      if (this.config.enableCostGovernance && this.costController) {
        const batchCost = this.estimateBatchCost(batch);
        if (!this.canAffordBatch(batchCost)) {
          await this.emitEvent('swarm:budget-exceeded', {
            batchSize: batch.length,
            estimatedCost: batchCost,
          });
          // Skip remaining tasks
          for (const task of batch) {
            this.results.set(task.id, this.makeSkippedResult(task, 'Budget exceeded'));
          }
          continue;
        }
      }

      // Execute batch with provider-level concurrency limiting
      const batchResults = await Promise.allSettled(
        batch.map(task => this.executeSingle(task))
      );

      for (const [i, result] of batchResults.entries()) {
        const task = batch[i];
        this.executionTimestamps.push(Date.now());

        if (result.status === 'fulfilled') {
          this.results.set(task.id, result.value);
          this.totalExecutionTime += result.value.executionTimeMs;
          this.totalCost += result.value.cost;
        } else {
          const errorResult = this.makeFailedResult(
            task,
            result.reason?.message ?? 'Unknown error'
          );
          this.results.set(task.id, errorResult);
        }
      }
    }

    await this.emitEvent('swarm:dispatch-complete', {
      total,
      completed: this.metrics.totalCompleted,
      failed: this.metrics.totalFailed,
      skipped: this.metrics.totalSkipped,
      totalCost: this.totalCost,
    });

    return new Map(this.results);
  }

  /**
   * Execute a single task with provider rate limiting and cost tracking.
   * This is the core execution unit — one agent running one task.
   */
  async executeSingle(task: FanOutTask): Promise<FanOutResult> {
    const startTime = Date.now();

    // Check abort signal
    if (this.abortController.signal.aborted) {
      return this.makeAbortedResult(task);
    }

    // Wait for a slot in the provider concurrency limit
    await this.acquireProviderSlot(task.provider);

    this.activeCount++;
    this.providerCounts.set(
      task.provider,
      (this.providerCounts.get(task.provider) ?? 0) + 1
    );

    let checkpointId: string | null = null;
    let retriesAttempted = 0;

    try {
      // Attempt execution with retries
      let lastError: Error | null = null;

      for (let attempt = 0; attempt <= this.config.retryAttempts; attempt++) {
        if (this.abortController.signal.aborted) {
          return this.makeAbortedResult(task);
        }

        try {
          // Create checkpoint before execution if enabled
          if (this.config.enableCheckpointing && this.recoveryOrchestrator) {
            const ck = await this.recoveryOrchestrator.createCheckpoint(
              `task-${task.id}`,
              'executing' as SwarmPhase,
              {},
              {
                [task.id]: {
                  id: task.id as any,
                  status: 'running',
                  type: task.type,
                  priority: task.priority,
                  retryCount: attempt,
                  createdAt: new Date(startTime).toISOString(),
                },
              },
              { taskInput: task.input }
            );
            checkpointId = ck.id;
          }

          // Check token budget if TokenCounter is available
          if (this.tokenCounter) {
            const tokenCheck = this.tokenCounter.canUseTokens(2048); // Estimated per-task
            if (!tokenCheck.allowed) {
              return this.makeSkippedResult(task, tokenCheck.reason || 'Token budget exceeded');
            }
          }

          // Execute via the agent loop (real tool use) when a runner is
          // installed; otherwise fall back to a single completion.
          let content: string;
          let usage: { promptTokens: number; completionTokens: number; totalTokens: number } | undefined;
          if (this.agentRunnerFactory) {
            const runner = this.agentRunnerFactory(task);
            const result = await runner.run(JSON.stringify(task.input));
            content = result.output;
          } else {
            const response = await this.providerExecutor.execute({
              model: task.model,
              messages: [
                {
                  role: 'system' as const,
                  content: `You are a ${task.type} agent executing task ${task.id}.`,
                },
                {
                  role: 'user' as const,
                  content: JSON.stringify(task.input),
                },
              ],
              temperature: 0.7,
              maxTokens: 4096,
            });
            content = response.content;
            usage = response.usage;
          }

          // Track token usage
          if (this.tokenCounter && usage) {
            this.tokenCounter.recordUsage(usage);
          }

          // Parse structured output
          let output: Record<string, unknown> = { content };
          try {
            const parsed = JSON.parse(content);
            if (typeof parsed === 'object') {
              output = parsed as Record<string, unknown>;
            }
          } catch {
            // Not JSON — use raw content
          }

          // Calculate approximate cost (rough estimate based on token usage)
          const cost = this.calculateCost(task, { usage });

          // Track cost
          if (this.costController) {
            this.costController.recordCost(
              task.assignedAgent || 'unknown',
              task.model,
              task.provider,
              usage?.promptTokens || 0,
              usage?.completionTokens || 0
            );
          }

          await this.emitEvent('task:completed', {
            taskId: task.id,
            provider: task.provider,
            model: task.model,
            cost,
            executionTimeMs: Date.now() - startTime,
          });

          return {
            taskId: task.id,
            status: 'completed',
            output,
            error: null,
            executionTimeMs: Date.now() - startTime,
            cost,
            checkpointId,
            retriesAttempted,
          };
        } catch (err: any) {
          lastError = err;
          retriesAttempted = attempt + 1;

          const isRetryable = this.isRetryableError(err);
          if (!isRetryable) {
            // Non-retryable error — fail immediately
            break;
          }

          if (attempt < this.config.retryAttempts) {
            // Exponential backoff before retry
            const delay = Math.min(1000 * Math.pow(2, attempt), 30000);
            await this.sleep(delay);

            await this.emitEvent('task:retrying', {
              taskId: task.id,
              attempt: attempt + 1,
              nextDelay: delay,
              error: err.message,
            });
          }
        }
      }

      // All retries exhausted
      return this.makeFailedResult(task, lastError?.message ?? 'Max retries exceeded');
    } finally {
      this.activeCount--;
      this.providerCounts.set(
        task.provider,
        (this.providerCounts.get(task.provider) ?? 1) - 1
      );
    }
  }

  /**
   * Abort all running tasks.
   * Already running tasks will complete but queued tasks will be skipped.
   */
  abort(): void {
    this.abortController.abort();
  }

  /**
   * Get current dispatch metrics
   */
  get metrics(): FanOutMetrics {
    const completed = Array.from(this.results.values())
      .filter(r => r.status === 'completed').length;
    const failed = Array.from(this.results.values())
      .filter(r => r.status === 'failed').length;
    const skipped = Array.from(this.results.values())
      .filter(r => r.status === 'skipped').length;
    const aborted = Array.from(this.results.values())
      .filter(r => r.status === 'aborted').length;

    return {
      activeCount: this.activeCount,
      providerCounts: Object.fromEntries(this.providerCounts),
      totalCompleted: completed,
      totalFailed: failed,
      totalSkipped: skipped,
      totalAborted: aborted,
      averageExecutionTime: completed > 0
        ? this.totalExecutionTime / completed
        : 0,
      totalCost: this.totalCost,
    };
  }

  /**
   * Get a single result by task ID
   */
  getResult(taskId: string): FanOutResult | undefined {
    return this.results.get(taskId);
  }

  /**
   * Reset all results and metrics
   */
  reset(): void {
    this.results.clear();
    this.activeCount = 0;
    this.providerCounts.clear();
    this.totalExecutionTime = 0;
    this.totalCost = 0;
    this.executionTimestamps = [];
    this.abortController = new AbortController();
  }

  /**
   * Get the current configuration
   */
  getConfig(): FanOutConfig {
    return { ...this.config };
  }

  // =========================================================================
  // Private: Provider Rate Limiting
  // =========================================================================

  /**
   * Acquire a slot in the provider's concurrency limit.
   * Waits (with polling) if the provider is at capacity.
   */
  private async acquireProviderSlot(provider: string): Promise<void> {
    while (true) {
      const current = this.providerCounts.get(provider) ?? 0;
      if (current < this.config.maxConcurrencyPerProvider) {
        return;
      }
      // Wait 50ms and retry
      await this.sleep(50);
    }
  }

  // =========================================================================
  // Private: Cost Management
  // =========================================================================

  /**
   * Estimate the total cost of a batch of tasks (rough estimate)
   */
  private estimateBatchCost(tasks: FanOutTask[]): number {
    return tasks.reduce((sum, t) => sum + (t.estimatedCost ?? 0.01), 0);
  }

  /**
   * Check if the remaining budget can afford a batch
   */
  private canAffordBatch(estimatedCost: number): boolean {
    if (!this.costController) return true;

    // Use the global summary to check budget
    const globalSummary = this.costController.getGlobalSummary(86400000); // Last 24h

    return globalSummary.totalCost + estimatedCost < this.config.dailyBudgetCap;
  }

  /**
   * Calculate the cost of a completed task based on model pricing
   */
  private calculateCost(task: FanOutTask, response: { usage?: { promptTokens: number; completionTokens: number } }): number {
    if (!response.usage) return 0.01; // Approximate minimum

    const pricing = this.costController?.getPricing(task.model);
    if (!pricing) return 0.01;

    return (
      (response.usage.promptTokens / 1000000) * pricing.inputCostPerMTok +
      (response.usage.completionTokens / 1000000) * pricing.outputCostPerMTok
    );
  }

  // =========================================================================
  // Private: Error Handling
  // =========================================================================

  /**
   * Determine if an error is retryable
   */
  private isRetryableError(err: any): boolean {
    const msg = (err.message || String(err)).toLowerCase();
    // Rate limits, timeouts, server errors are retryable
    if (msg.includes('rate limit') || msg.includes('429')) return true;
    if (msg.includes('timeout') || msg.includes('timed out')) return true;
    if (msg.includes('server error') || msg.includes('500') || msg.includes('502') || msg.includes('503')) return true;
    if (msg.includes('service unavailable')) return true;
    if (msg.includes('too many requests')) return true;
    // Auth errors, model not found, bad request are NOT retryable
    if (msg.includes('auth') || msg.includes('401') || msg.includes('403')) return false;
    if (msg.includes('model not found') || msg.includes('404')) return false;
    if (msg.includes('bad request') || msg.includes('400')) return false;
    // Default: only retry known-retryable errors
    return false;
  }

  // =========================================================================
  // Private: Result Builders
  // =========================================================================

  private makeAbortedResult(task: FanOutTask): FanOutResult {
    return {
      taskId: task.id,
      status: 'aborted',
      output: null,
      error: 'Execution aborted',
      executionTimeMs: 0,
      cost: 0,
      checkpointId: null,
      retriesAttempted: 0,
    };
  }

  private makeSkippedResult(task: FanOutTask, reason: string): FanOutResult {
    return {
      taskId: task.id,
      status: 'skipped',
      output: null,
      error: reason,
      executionTimeMs: 0,
      cost: 0,
      checkpointId: null,
      retriesAttempted: 0,
    };
  }

  private makeFailedResult(task: FanOutTask, error: string): FanOutResult {
    return {
      taskId: task.id,
      status: 'failed',
      output: null,
      error,
      executionTimeMs: 0,
      cost: 0,
      checkpointId: null,
      retriesAttempted: this.config.retryAttempts,
    };
  }

  // =========================================================================
  // Private: Utilities
  // =========================================================================

  private async emitEvent(type: string, data: Record<string, unknown>): Promise<void> {
    if (!this.config.emitEvents) return;
    try {
      await globalEventBus.emit(
        EventBus.createEvent(type as any, 'fan-out-dispatcher', data)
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

export function createFanOutDispatcher(
  agentRegistry: AgentRegistry,
  providerExecutor: ProviderExecutor,
  config?: Partial<FanOutConfig>,
  costController?: CostController,
  recoveryOrchestrator?: SwarmRecoveryOrchestrator,
  tokenCounter?: TokenCounter
): FanOutDispatcher {
  return new FanOutDispatcher(
    agentRegistry,
    providerExecutor,
    config,
    costController,
    recoveryOrchestrator,
    tokenCounter
  );
}
