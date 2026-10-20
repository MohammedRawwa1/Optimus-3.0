/**
 * MetaPlanner — LLM-powered hierarchical task planner for MIMO 3.0
 *
 * Accepts a high-level user goal and produces an executable plan by:
 * 1. Decomposing the goal into a DAG of sub-tasks (via TaskDecomposer)
 * 2. Assigning each sub-task to the optimal agent role + LLM provider
 * 3. Executing the plan with adaptive re-planning on failures
 * 4. Emitting real-time progress events for dashboard visualization
 *
 * Phase 2 integration:
 * - Optional FanOutDispatcher for 300+ parallel agent dispatch
 * - Optional BatchExecutor for rate-limited batch execution
 * - Strategy-based execution routing (fan-out → dispatcher, batch → executor)
 *
 * This is the central intelligence of MIMO 3.0 — replacing the static
 * SwarmHub with dynamic, context-aware swarm orchestration.
 *
 * Adapted from:
 * - UPGRADE-PLAN-2026.md Section 4.1 — MetaPlanner code template
 * - ruflo-main/v3/coordination/swarm-hub (dynamic expansion pattern)
 * - Kimi K2.6 DAG decomposition pattern (functional equivalent)
 * - Existing AgentRegistry, TaskOrchestrator, DAGEngine patterns
 */

import {
  EventBus,
  globalEventBus,
  type AgentDefinition,
  type AgentState,
  type TaskDefinition,
  type TaskResult,
  type Result,
  success,
  failure,
} from '@optimus/core';
// Inlined DAG types to avoid circular dependency with @optimus/workflow-engine
interface DAGNode {
  id: string;
  name: string;
  type: 'task' | 'skill' | 'subworkflow' | 'condition' | 'parallel';
  config: Record<string, unknown>;
  input?: Record<string, unknown>;
  timeout?: number;
  retryAttempts?: number;
  metadata?: Record<string, unknown>;
}

interface DAGEdge {
  from: string;
  to: string;
  condition?: 'success' | 'failure' | 'always';
  data?: Record<string, unknown>;
}

interface DAGDefinition {
  id: string;
  name: string;
  description: string;
  nodes: DAGNode[];
  edges: DAGEdge[];
  metadata?: Record<string, unknown>;
}

/** Minimal DAGEngine interface for the methods we actually use */
interface DAGEngine {
  register(dag: DAGDefinition): void;
  get(id: string): DAGDefinition | undefined;
  has(id: string): boolean;
}
import { ModelRouter, ProviderExecutor } from './providers.js';
import { AgentRegistry } from './agent-registry.js';
import { TaskDecomposer, type DecomposedTask, type DecompositionResult, createTaskDecomposer } from './task-decomposer.js';
import { SwarmRecoveryOrchestrator, type SwarmPhase } from './checkpoint-recovery.js';
import { FanOutDispatcher, type FanOutTask, type FanOutResult, createFanOutDispatcher } from './fan-out-dispatcher.js';
import { BatchExecutor, type BatchTask, type BatchExecutionResult, createBatchExecutor } from './batch-executor.js';
import { CostController } from './cost-governance.js';
import { TokenCounter } from './token-counter.js';
import {
  ResultAggregator,
  createResultAggregator,
  type AggregatedResult,
  type AggregationStrategy,
} from './result-aggregator.js';
import {
  FactChecker,
  createFactChecker,
  type FactCheckReport,
} from './fact-checker.js';
import { SynthesisOrchestrator } from './synthesis-orchestrator.js';

// Expert Mode — L99 prompt escalation (Phase 4.6)
import {
  ExpertMode,
} from '@optimus/prompt-engine';

// =============================================================================
// Types
// =============================================================================

export type ExecutionStrategy = 'fan-out' | 'batch' | 'dynamic';

export interface MetaPlan {
  /** Unique plan ID */
  id: string;
  /** Original user goal */
  goal: string;
  /** Decomposed sub-tasks */
  subTasks: DecomposedTask[];
  /** DAG definition for the workflow engine */
  dagDefinition: DAGDefinition;
  /** Execution strategy */
  strategy: ExecutionStrategy;
  /** Estimated total cost in USD */
  estimatedCost: number;
  /** Current phase of execution */
  phase: MetaPlanPhase;
  /** Results of completed tasks */
  results: Map<string, unknown>;
  /** When the plan was created */
  createdAt: number;
  /** When execution started */
  startedAt?: number;
  /** When execution completed */
  completedAt?: number;
  /** Error if plan failed */
  error?: string;
  /** Phase 3: Raw FanOutResult[] from dispatcher/batch (for aggregation + fact-checking) */
  rawResults?: FanOutResult[];
  /** Phase 3: Aggregated output from ResultAggregator */
  aggregatedOutput?: Record<string, unknown>;
  /** Phase 3: Aggregation summary */
  aggregationSummary?: import('./result-aggregator.js').AggregationSummary;
  /** Phase 3: Fact-check report */
  factCheckReport?: FactCheckReport;
}

export type MetaPlanPhase =
  | 'initializing'
  | 'planning'
  | 'decomposing'
  | 'assigning'
  | 'executing'
  | 'recovering'
  | 'synthesizing'
  | 'completed'
  | 'failed';

export interface MetaPlannerConfig {
  /** Model to use for task decomposition */
  decompositionModel: string;
  /** Max sub-tasks per decomposition */
  maxSubtasks: number;
  /** Max retries for failed sub-tasks */
  maxRetriesPerTask: number;
  /** Whether to emit detailed planning events */
  emitEvents: boolean;
  /** Enable automatic recovery from failures */
  enableAutoRecovery: boolean;
  /** Checkpoint interval in ms */
  checkpointIntervalMs: number;
  /** Enable FanOutDispatcher for fan-out strategies (Phase 2) */
  enableFanOutDispatcher: boolean;
  /** Enable BatchExecutor for batch strategies (Phase 2) */
  enableBatchExecutor: boolean;
  /** Number of parallel tasks per level (for fallback level-by-level) */
  levelConcurrency: number;
  /** Enable synthesis pipeline (aggregation + fact-checking) after execution */
  enableSynthesis: boolean;
  /** Merge strategy for ResultAggregator */
  aggregationStrategy?: AggregationStrategy;
}

export interface MetaPlannerMetrics {
  totalPlansCreated: number;
  totalPlansCompleted: number;
  totalPlansFailed: number;
  totalTasksDecomposed: number;
  totalTasksCompleted: number;
  totalTasksFailed: number;
  totalRecoveries: number;
  averagePlanningTime: number;
  averageExecutionTime: number;
}

// =============================================================================
// Agent Assignment Strategy
// =============================================================================

/** Provider cost tiers for cost-aware agent assignment */
const PROVIDER_COST_TIERS: Record<string, { cheap: string[]; standard: string[]; expensive: string[] }> = {
  research: { cheap: ['gemini-2.0-flash', 'deepseek-chat'], standard: ['claude-sonnet-4-20250514'], expensive: [] },
  analysis: { cheap: ['deepseek-chat', 'gpt-4o-mini'], standard: ['claude-sonnet-4-20250514'], expensive: ['claude-opus-4-20250514'] },
  code: { cheap: ['deepseek-chat'], standard: ['gpt-4o', 'claude-sonnet-4-20250514'], expensive: ['claude-opus-4-20250514'] },
  review: { cheap: ['gpt-4o-mini'], standard: ['claude-sonnet-4-20250514'], expensive: ['claude-opus-4-20250514'] },
  data: { cheap: ['deepseek-chat'], standard: ['gpt-4o'], expensive: [] },
  write: { cheap: ['deepseek-chat', 'gpt-4o-mini'], standard: ['claude-sonnet-4-20250514'], expensive: [] },
  test: { cheap: ['gpt-4o-mini'], standard: ['deepseek-chat', 'claude-sonnet-4-20250514'], expensive: [] },
};

// =============================================================================
// MetaPlanner
// =============================================================================

export class MetaPlanner {
  private config: MetaPlannerConfig;
  private modelRouter: ModelRouter;
  private providerExecutor: ProviderExecutor;
  private taskDecomposer: TaskDecomposer;
  private agentRegistry: AgentRegistry;
  private recoveryOrchestrator: SwarmRecoveryOrchestrator;
  private dagEngine?: DAGEngine;
  /** Phase 2: Optional parallel execution engines */
  private fanOutDispatcher?: FanOutDispatcher;
  private batchExecutor?: BatchExecutor;
  private costController?: CostController;
  private tokenCounter?: TokenCounter;
  /** Phase 3: Synthesis & verification */
  private resultAggregator?: ResultAggregator;
  private factChecker?: FactChecker;
  private synthesisOrchestrator?: SynthesisOrchestrator;

  /** Phase 4.6: Expert Mode for automatic prompt escalation */
  private expertMode?: ExpertMode;

  /** Active plans */
  private plans: Map<string, MetaPlan> = new Map();
  /** Metrics */
  private metrics: MetaPlannerMetrics = {
    totalPlansCreated: 0,
    totalPlansCompleted: 0,
    totalPlansFailed: 0,
    totalTasksDecomposed: 0,
    totalTasksCompleted: 0,
    totalTasksFailed: 0,
    totalRecoveries: 0,
    averagePlanningTime: 0,
    averageExecutionTime: 0,
  };

  constructor(
    modelRouter: ModelRouter,
    agentRegistry: AgentRegistry,
    config?: Partial<MetaPlannerConfig>,
    dagEngine?: DAGEngine,
    recoveryOrchestrator?: SwarmRecoveryOrchestrator,
    costController?: CostController,
    tokenCounter?: TokenCounter,
    fanOutDispatcher?: FanOutDispatcher,
    batchExecutor?: BatchExecutor,
    resultAggregator?: ResultAggregator,
    factChecker?: FactChecker,
    synthesisOrchestrator?: SynthesisOrchestrator,
    expertMode?: ExpertMode
  ) {
    this.modelRouter = modelRouter;
    this.agentRegistry = agentRegistry;
    this.providerExecutor = new ProviderExecutor(modelRouter);
    this.taskDecomposer = createTaskDecomposer(modelRouter, {
      decompositionModel: config?.decompositionModel || 'deepseek-chat',
      maxSubtasks: config?.maxSubtasks || 20,
    });
    this.dagEngine = dagEngine;
    this.recoveryOrchestrator = recoveryOrchestrator || new SwarmRecoveryOrchestrator();
    this.costController = costController;
    this.tokenCounter = tokenCounter;
    this.fanOutDispatcher = fanOutDispatcher;
    this.batchExecutor = batchExecutor;
    this.resultAggregator = resultAggregator;
    this.factChecker = factChecker;
    this.synthesisOrchestrator = synthesisOrchestrator;
    this.expertMode = expertMode;

    this.config = {
      decompositionModel: 'deepseek-chat',
      maxSubtasks: 20,
      maxRetriesPerTask: 3,
      emitEvents: true,
      enableAutoRecovery: true,
      checkpointIntervalMs: 30000,
      enableFanOutDispatcher: true,
      enableBatchExecutor: true,
      enableSynthesis: true,
      aggregationStrategy: undefined,
      levelConcurrency: 50,
      ...config,
    };

    // Register recovery hook
    this.recoveryOrchestrator.onRecovery('meta-planner', async (checkpoint) => {
      console.log(`[MetaPlanner] Recovery from checkpoint: ${checkpoint.id}, phase: ${checkpoint.phase}`);
      this.metrics.totalRecoveries++;
    });
  }

  /**
   * Accept a high-level goal and produce an executable MetaPlan.
   * This is the main entry point for the MIMO 3.0 orchestrator.
   */
  async plan(goal: string, context?: Record<string, unknown>): Promise<MetaPlan> {
    const startTime = Date.now();
    const planId = `plan-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    await this.emitEvent('planner:started', {
      planId,
      goal,
      phase: 'planning',
    });

    this.metrics.totalPlansCreated++;

    // Phase 1: Decompose goal into sub-tasks
    await this.emitEvent('planner:decomposing', { planId, goal });
    this.setPlanPhase(planId, 'decomposing');

    const decomposition = await this.taskDecomposer.decompose(goal, context);
    this.metrics.totalTasksDecomposed += decomposition.tasks.length;

    // Phase 2: Assign agents and models to each task
    await this.emitEvent('planner:assigning', {
      planId,
      taskCount: decomposition.tasks.length,
    });
    this.setPlanPhase(planId, 'assigning');

    const assignedTasks = this.assignAgents(decomposition.tasks);

    // Phase 3: Build DAG definition
    const dagDefinition = this.taskDecomposer.toDagDefinition(
      planId,
      goal.slice(0, 50),
      assignedTasks
    );

    // Register DAG if engine is available
    if (this.dagEngine) {
      try {
        this.dagEngine.register(dagDefinition);
      } catch (err: any) {
        // DAG may have cycles from LLM — log and continue
        console.warn(`[MetaPlanner] DAG registration warning: ${err.message}`);
      }
    }

    const plan: MetaPlan = {
      id: planId,
      goal,
      subTasks: assignedTasks,
      dagDefinition,
      strategy: decomposition.strategy,
      estimatedCost: decomposition.estimatedCost,
      phase: 'initializing',
      results: new Map(),
      createdAt: Date.now(),
    };

    this.plans.set(planId, plan);

    // Create initial checkpoint
    await this.createCheckpoint(plan);

    const planningTime = Date.now() - startTime;
    this.metrics.averagePlanningTime = (
      this.metrics.averagePlanningTime * (this.metrics.totalPlansCreated - 1) + planningTime
    ) / this.metrics.totalPlansCreated;

    await this.emitEvent('planner:planned', {
      planId,
      taskCount: assignedTasks.length,
      strategy: decomposition.strategy,
      estimatedCost: decomposition.estimatedCost,
      planningTime,
      reasoning: decomposition.reasoning,
    });

    return plan;
  }

  /**
   * Execute a MetaPlan with strategy-based routing.
   *
   * - 'fan-out' strategy: uses FanOutDispatcher for max parallelism (300+ agents)
   * - 'batch' strategy: uses BatchExecutor for rate-limited parallel execution
   * - 'dynamic' strategy: falls back to level-by-level DAG execution
   *
   * All strategies include adaptive re-planning on failures.
   */
  async execute(plan: MetaPlan): Promise<Map<string, unknown>> {
    const startTime = Date.now();

    plan.startedAt = startTime;
    plan.phase = 'executing';

    await this.emitEvent('planner:executing', {
      planId: plan.id,
      phase: 'executing',
      taskCount: plan.subTasks.length,
      strategy: plan.strategy,
    });

    // Start auto-checkpointing
    await this.startCheckpointing(plan);

    // Route to the appropriate execution engine based on strategy
    let results: Map<string, unknown>;

    switch (plan.strategy) {
      case 'fan-out':
        results = await this.executeWithFanOut(plan);
        break;
      case 'batch':
        results = await this.executeWithBatch(plan);
        break;
      default:
        results = await this.executeLevelByLevel(plan);
        break;
    }

    plan.results = results;

    // Phase 3: Synthesis pipeline — aggregate results, then fact-check
    if (this.config.enableSynthesis && results.size > 0) {
      plan.phase = 'synthesizing';
      await this.emitEvent('planner:synthesizing', {
        planId: plan.id,
        phase: 'synthesizing',
        totalResults: results.size,
      });

      await this.runSynthesis(plan);
    }

    // Finalize
    if (plan.phase === ('executing' as MetaPlanPhase) || plan.phase === ('recovering' as MetaPlanPhase) || plan.phase === ('synthesizing' as MetaPlanPhase)) {
      plan.phase = 'completed';
      plan.completedAt = Date.now();
      this.metrics.totalPlansCompleted++;

      const executionTime = Date.now() - startTime;
      this.metrics.averageExecutionTime = (
        this.metrics.averageExecutionTime * (this.metrics.totalPlansCompleted - 1) + executionTime
      ) / this.metrics.totalPlansCompleted;

      await this.emitEvent('planner:completed', {
        planId: plan.id,
        completedTasks: results.size,
        failedTasks: this.metrics.totalTasksFailed,
        aggregated: !!plan.aggregatedOutput,
        factChecked: !!plan.factCheckReport,
        executionTime,
      });
    }

    // Stop checkpointing
    this.recoveryOrchestrator.stopAutoCheckpoint();

    // Return the aggregated output if synthesis was performed, otherwise raw results
    return plan.aggregatedOutput
      ? new Map(Object.entries(plan.aggregatedOutput).filter(([k]) => !k.startsWith('_')))
      : results;
  }

  /**
   * Plan and execute in one call (convenience method)
   */
  async planAndExecute(
    goal: string,
    context?: Record<string, unknown>
  ): Promise<{ plan: MetaPlan; results: Map<string, unknown> }> {
    const plan = await this.plan(goal, context);
    const results = await this.execute(plan);
    return { plan, results };
  }

  /**
   * Get a plan by ID
   */
  getPlan(planId: string): MetaPlan | undefined {
    return this.plans.get(planId);
  }

  /**
   * Get all active plans
   */
  getActivePlans(): MetaPlan[] {
    return Array.from(this.plans.values())
      .filter(p => p.phase === ('executing' as MetaPlanPhase) || p.phase === ('recovering' as MetaPlanPhase));
  }

  /**
   * Get planner metrics
   */
  getMetrics(): MetaPlannerMetrics {
    return { ...this.metrics };
  }

  /**
   * Get the TaskDecomposer instance (for configuration)
   */
  getTaskDecomposer(): TaskDecomposer {
    return this.taskDecomposer;
  }

  /**
   * Get the recovery orchestrator
   */
  getRecoveryOrchestrator(): SwarmRecoveryOrchestrator {
    return this.recoveryOrchestrator;
  }

  /**
   * Get the FanOutDispatcher instance (Phase 2)
   */
  getFanOutDispatcher(): FanOutDispatcher | undefined {
    return this.fanOutDispatcher;
  }

  /**
   * Get the BatchExecutor instance (Phase 2)
   */
  getBatchExecutor(): BatchExecutor | undefined {
    return this.batchExecutor;
  }

  /**
   * Get the ResultAggregator instance (Phase 3)
   */
  getResultAggregator(): ResultAggregator | undefined {
    return this.resultAggregator;
  }

  /**
   * Get the FactChecker instance (Phase 3)
   */
  getFactChecker(): FactChecker | undefined {
    return this.factChecker;
  }

  /**
   * Get the SynthesisOrchestrator instance (Phase 3)
   */
  getSynthesisOrchestrator(): SynthesisOrchestrator | undefined {
    return this.synthesisOrchestrator;
  }

  /**
   * Update configuration at runtime
   */
  updateConfig(update: Partial<MetaPlannerConfig>): void {
    this.config = { ...this.config, ...update };
  }

  // =========================================================================
  // Private: Synthesis Pipeline (Phase 3)
  // =========================================================================

  /**
   * Run the synthesis pipeline on a completed plan:
   * 1. Aggregate raw results via ResultAggregator (dedup + merge)
   * 2. Fact-check aggregated outputs via FactChecker (claim extraction + contradiction detection)
   *
   * This is the key differentiator from Kimi K2.6 — transforming raw parallel
   * outputs into verified, deduplicated, coherent results.
   */
  private async runSynthesis(plan: MetaPlan): Promise<void> {
    if (!plan.rawResults || plan.rawResults.length === 0) return;

    // If SynthesisOrchestrator is available, delegate the full pipeline
    if (this.synthesisOrchestrator) {
      await this.emitEvent('planner:synthesizing', {
        planId: plan.id,
        inputCount: plan.rawResults.length,
      });

      const synthesisResult = await this.synthesisOrchestrator.orchestrate(
        plan.rawResults,
        {
          strategy: this.config.aggregationStrategy,
          type: plan.subTasks[0]?.type,
          context: { goal: plan.goal, planId: plan.id },
        }
      );

      plan.aggregatedOutput = synthesisResult.aggregatedOutput;
      plan.aggregationSummary = synthesisResult.aggregationSummary;
      plan.factCheckReport = synthesisResult.factCheckReport;

      await this.emitEvent('planner:synthesis-completed', {
        planId: plan.id,
        duplicatesRemoved: synthesisResult.duplicatesRemoved,
        verificationScore: synthesisResult.verificationScore,
        processingTimeMs: synthesisResult.processingTimeMs,
      });
    } else {
      // Fallback: inline synthesis (if SynthesisOrchestrator not provided)
      // Step 1: Aggregate results
      if (this.resultAggregator) {
        await this.emitEvent('planner:aggregating', {
          planId: plan.id,
          inputCount: plan.rawResults.length,
        });

        const aggregated = await this.resultAggregator.aggregate(
          plan.rawResults,
          {
            strategy: this.config.aggregationStrategy,
            type: plan.subTasks[0]?.type,
            context: { goal: plan.goal, planId: plan.id },
          }
        );

        plan.aggregatedOutput = aggregated.output;
        plan.aggregationSummary = aggregated.summary;

        await this.emitEvent('planner:aggregated', {
          planId: plan.id,
          duplicatesRemoved: aggregated.summary.duplicatesRemoved,
          uniqueCount: aggregated.summary.uniqueCount,
          strategyUsed: aggregated.summary.strategyUsed,
          processingTimeMs: aggregated.summary.processingTimeMs,
        });

        // Step 2: Fact-check the individual results
        if (this.factChecker && aggregated.individualResults) {
          await this.emitEvent('planner:fact-checking', {
            planId: plan.id,
            outputsToCheck: aggregated.individualResults.length,
          });

          const factCheckReport = await this.factChecker.check(aggregated.individualResults);
          plan.factCheckReport = factCheckReport;

          await this.emitEvent('planner:fact-checked', {
            planId: plan.id,
            totalClaims: factCheckReport.summary.totalClaims,
            contradictionsFound: factCheckReport.summary.contradictionsFound,
            contradictionsResolved: factCheckReport.summary.contradictionsResolved,
            verificationScore: factCheckReport.verificationScore,
            overallConfidence: factCheckReport.summary.overallConfidence,
          });
        }
      }
    }

    // Persist checkpoint with synthesis results
    await this.createCheckpoint(plan, plan.results);
  }

  /**
   * Attempt to recover a plan from a previous checkpoint
   */
  async recoverPlan(planId: string): Promise<MetaPlan | null> {
    const recoveryResult = await this.recoveryOrchestrator.recover(planId);
    if (!recoveryResult.recovered) return null;

    // Try to find the plan in memory
    const plan = this.plans.get(planId);
    if (plan) {
      plan.phase = 'recovering';
      return plan;
    }

    return null;
  }

  // =========================================================================
  // Private: Strategy-Based Execution
  // =========================================================================

  /**
   * Execute using FanOutDispatcher for max parallelism (300+ agents).
   * Best for independent tasks where >70% have no dependencies.
   */
  private async executeWithFanOut(plan: MetaPlan): Promise<Map<string, unknown>> {
    const results = new Map<string, unknown>();

    const fanOutTasks: FanOutTask[] = plan.subTasks.map(t => ({
      id: t.id,
      type: t.type,
      input: {
        title: t.title,
        description: t.description,
        ...t.metadata,
      },
      provider: t.provider || 'deepseek',
      model: t.model || 'deepseek-chat',
      priority: t.priority as 'critical' | 'high' | 'normal' | 'low',
      estimatedCost: t.estimatedTokens ? t.estimatedTokens * 0.00001 : 0.01,
      assignedAgent: t.assignedAgent,
    }));

    if (this.fanOutDispatcher && this.config.enableFanOutDispatcher) {
      const dispatchResults = await this.fanOutDispatcher.dispatchAll(fanOutTasks);

      for (const [taskId, result] of dispatchResults) {
        if (result.status === 'completed' && result.output) {
          results.set(taskId, result.output);
          this.metrics.totalTasksCompleted++;

          // Persist checkpoint so on-disk state reflects the completed task.
          // Pass the live results map so createCheckpoint correctly marks
          // this task as completed (plan.results is empty during execution).
          await this.createCheckpoint(plan, results);

          await this.emitEvent('task:completed', {
            planId: plan.id,
            taskId,
            executionTimeMs: result.executionTimeMs,
            cost: result.cost,
          });
        } else {
          this.metrics.totalTasksFailed++;
          await this.emitEvent('task:failed', {
            planId: plan.id,
            taskId,
            error: result.error,
          });
        }
      }

      // Store raw results on the plan for the synthesis pipeline.
      plan.rawResults = Array.from(dispatchResults.values());
    } else {
      // Fallback: execute tasks sequentially via ProviderExecutor
      for (const task of fanOutTasks) {
        const agentResult = await this.executeTask(
          { id: task.id, type: task.type, title: '', description: '', priority: task.priority, dependsOn: [], requiredCapabilities: [], retryCount: 0, metadata: task.input },
          plan
        );
        if (agentResult.success) {
          results.set(task.id, agentResult.value);
          this.metrics.totalTasksCompleted++;
        } else {
          this.metrics.totalTasksFailed++;
        }
      }
    }

    return results;
  }

  /**
   * Execute using BatchExecutor for rate-limited batch processing.
   * Best for tasks where all are the same type.
   */
  private async executeWithBatch(plan: MetaPlan): Promise<Map<string, unknown>> {
    const results = new Map<string, unknown>();

    const batchTasks: BatchTask[] = plan.subTasks.map(t => ({
      id: t.id,
      type: t.type,
      input: {
        title: t.title,
        description: t.description,
        ...t.metadata,
      },
      provider: t.provider || 'deepseek',
      model: t.model || 'deepseek-chat',
      priority: t.priority as 'critical' | 'high' | 'normal' | 'low',
      estimatedCost: t.estimatedTokens ? t.estimatedTokens * 0.00001 : 0.01,
      assignedAgent: t.assignedAgent,
    }));

    if (this.batchExecutor && this.config.enableBatchExecutor) {
      const batchResult = await this.batchExecutor.executeBatch(batchTasks);

      for (const [taskId, result] of batchResult.results) {
        if (result.status === 'completed' && result.output) {
          results.set(taskId, result.output);
          this.metrics.totalTasksCompleted++;

          // Persist checkpoint so on-disk state reflects the completed batch task.
          // Pass the live results map so createCheckpoint correctly marks
          // this batch task as completed.
          await this.createCheckpoint(plan, results);

          await this.emitEvent('task:completed', {
            planId: plan.id,
            taskId,
          });
        } else {
          this.metrics.totalTasksFailed++;
          await this.emitEvent('task:failed', {
            planId: plan.id,
            taskId,
            error: result.error,
          });
        }
      }

      // Store raw results on the plan for the synthesis pipeline.
      plan.rawResults = Array.from(batchResult.results.values());
    } else {
      // Fallback: execute tasks sequentially
      for (const task of batchTasks) {
        const agentResult = await this.executeTask(
          { id: task.id, type: task.type, title: '', description: '', priority: task.priority, dependsOn: [], requiredCapabilities: [], retryCount: 0, metadata: task.input },
          plan
        );
        if (agentResult.success) {
          results.set(task.id, agentResult.value);
          this.metrics.totalTasksCompleted++;
        } else {
          this.metrics.totalTasksFailed++;
        }
      }
    }

    return results;
  }

  /**
   * Execute level-by-level respecting DAG dependencies (fallback for 'dynamic' strategy).
   * Tasks within the same level run in parallel via Promise.allSettled.
   */
  private async executeLevelByLevel(plan: MetaPlan): Promise<Map<string, unknown>> {
    const executionOrder = this.topologicalSort(plan.subTasks);
    const results = new Map<string, unknown>();
    const failedTasks: DecomposedTask[] = [];

    for (const level of executionOrder) {
      if (plan.phase === ('failed' as MetaPlanPhase)) break;

      // Execute tasks in this level in parallel with configurable concurrency
      const chunks = this.chunkArray(level, this.config.levelConcurrency);

      for (const chunk of chunks) {
        const levelResults = await Promise.allSettled(
          chunk.map(async (task) => {
            const agentResult = await this.executeTask(task, plan);
            return { task, result: agentResult };
          })
        );

        // Process results
        for (const item of levelResults) {
          if (item.status === 'fulfilled') {
            const { task, result } = item.value;
            if (result.success) {
              results.set(task.id, result.value);
              this.metrics.totalTasksCompleted++;
              await this.emitEvent('task:completed', {
                planId: plan.id,
                taskId: task.id,
                type: task.type,
              });
            } else {
              failedTasks.push(task);
              this.metrics.totalTasksFailed++;
              await this.emitEvent('task:failed', {
                planId: plan.id,
                taskId: task.id,
                error: result.error?.message,
              });
            }
          }
        }
      }

      // Handle failed tasks with adaptive re-planning
      if (failedTasks.length > 0 && this.config.enableAutoRecovery) {
        plan.phase = 'recovering';
        const recoveryResult = await this.handleFailures(plan, failedTasks, results);
        if (!recoveryResult) {
          plan.phase = 'failed';
          plan.error = 'Adaptive re-planning failed';
          await this.emitEvent('planner:failed', {
            planId: plan.id,
            failedCount: failedTasks.length,
          });
        } else {
          plan.phase = 'executing';
          failedTasks.length = 0;
        }
      }

      // Emit progress update
      await this.emitEvent('swarm:progress', {
        planId: plan.id,
        phase: plan.phase,
        completedTasks: results.size,
        totalTasks: plan.subTasks.length,
        progress: results.size / plan.subTasks.length,
      });
    }

    return results;
  }

  // =========================================================================
  // Private: Agent Assignment
  // =========================================================================

  /**
   * Assign agents and models to each decomposed task based on:
   * 1. Required capabilities → matching agent role
   * 2. Task type → optimal model tier (cheap/standard/expensive)
   * 3. Agent availability → only assign to idle agents
   */
  private assignAgents(tasks: DecomposedTask[]): DecomposedTask[] {
    const availableAgents = this.agentRegistry.listAgents('idle');

    for (const task of tasks) {
      // Find the best agent for this task
      const agent = this.selectBestAgent(task, availableAgents);
      if (agent) {
        task.assignedAgent = agent.id;
      }

      // Select the optimal model based on task type
      const modelSelection = this.selectModel(task);
      task.provider = modelSelection.provider;
      task.model = modelSelection.model;
    }

    return tasks;
  }

  /**
   * Select the best agent for a task based on capability match
   */
  private selectBestAgent(
    task: DecomposedTask,
    availableAgents: AgentState[]
  ): AgentState | undefined {
    if (availableAgents.length === 0) return undefined;

    // Score agents by capability match
    const scored = availableAgents.map(agent => {
      const definition = this.agentRegistry.getDefinition(agent.id);
      if (!definition) return { agent, score: 0 };

      const matchingCaps = task.requiredCapabilities.filter(cap =>
        definition.capabilities.some(c => c.name === cap)
      ).length;

      // Prefer agents with more matching capabilities and fewer completed tasks (load balancing)
      return {
        agent,
        score: matchingCaps - (agent.metrics.tasksCompleted * 0.01),
      };
    });

    // Pick the best scoring agent
    scored.sort((a, b) => b.score - a.score);
    return scored[0]?.score > 0 ? scored[0].agent : undefined;
  }

  /**
   * Select the optimal model based on task type and cost considerations
   */
  private selectModel(task: DecomposedTask): { provider: string; model: string } {
    const tiers = PROVIDER_COST_TIERS[task.type] || PROVIDER_COST_TIERS.analysis;

    // Check if expensive models are configured
    const hasExpensive = tiers.expensive.some(m => this.modelRouter.route(m));
    const hasStandard = tiers.standard.some(m => this.modelRouter.route(m));
    const hasCheap = tiers.cheap.some(m => this.modelRouter.route(m));

    // Route:
    // - Critical + high priority tasks get standard models
    // - Low priority tasks get cheap models
    // - Expensive models are reserved for complex analysis/code tasks
    if (task.priority === 'critical' || task.priority === 'high') {
      if (hasStandard) {
        const model = tiers.standard.find(m => this.modelRouter.route(m))!;
        return { provider: model.split('-')[0], model };
      }
    }

    if (task.priority === 'low' && hasCheap) {
      const model = tiers.cheap.find(m => this.modelRouter.route(m))!;
      return { provider: model.split('-')[0], model };
    }

    // Default: use cheap model
    if (hasCheap) {
      const model = tiers.cheap.find(m => this.modelRouter.route(m))!;
      return { provider: model.split('-')[0], model };
    }

    // Fallback: let the model router decide
    const fallback = this.modelRouter.route('deepseek-chat');
    if (fallback) {
      return { provider: fallback.provider, model: fallback.modelId };
    }

    return { provider: 'openai', model: 'gpt-4o-mini' };
  }

  // =========================================================================
  // Private: Task Execution
  // =========================================================================

  /**
   * Execute a single decomposed task against the assigned agent/provider.
   * Uses ExpertMode (if configured) for:
   * - Automatic expertise level selection based on task complexity
   * - Dynamic system prompt tailored to the expertise level
   * - Level-appropriate temperature and maxTokens
   */
  private async executeTask(
    task: DecomposedTask,
    plan: MetaPlan
  ): Promise<Result<unknown>> {
    if (!task.provider || !task.model) {
      return failure(new Error(`No provider/model assigned for task ${task.id}`));
    }

    // Build the task input text for complexity analysis
    const taskInput = `${task.title}: ${task.description}`;

    // If ExpertMode is available, use it to select the optimal expertise level
    // and generate the system prompt dynamically
    let systemPrompt: string;
    let temperature = 0.7;
    let maxTokens = 4096;
    let effectiveModel = task.model;

    if (this.expertMode) {
      // Compute budget remaining from cost controller's dashboard if available.
      // Uses the first global budget rule to determine how much budget is left (0-1 ratio).
      let budgetRemaining: number | undefined;
      if (this.costController) {
        try {
          const snapshot = this.costController.getDashboardSnapshot();
          const firstRule = snapshot.budgetStatus[0];
          if (firstRule && firstRule.budget > 0) {
            budgetRemaining = Math.max(0, 1 - firstRule.spent / firstRule.budget);
          }
        } catch {
          // Dashboard snapshot is best-effort
        }
      }

      // Build the expert prompt — this analyzes complexity, selects level,
      // applies budget gating, and returns the optimized system prompt + model
      const expertPrompt = this.expertMode.buildPrompt(taskInput, {
        levelOverride: task.priority === 'critical' ? 'expert' : undefined,
        budgetRemaining,
        taskType: task.type,
      });

      systemPrompt = expertPrompt.systemPrompt;
      temperature = expertPrompt.temperature;
      maxTokens = expertPrompt.maxTokens;

      // Only use expert-suggested model if it's routable (model is configured)
      if (this.modelRouter.route(expertPrompt.suggestedModel)) {
        effectiveModel = expertPrompt.suggestedModel;
      }

      // Emit event for observability
      await this.emitEvent('planner:expert-level', {
        planId: plan.id,
        taskId: task.id,
        level: expertPrompt.level,
        reasoning: expertPrompt.selectionReason,
        suggestedModel: expertPrompt.suggestedModel,
      });
    } else {
      // Fallback: use the static system prompt (existing behavior)
      systemPrompt = `You are a ${task.type} agent. Task: ${task.title}. ${task.description}`;
    }

    const request = {
      model: effectiveModel,
      messages: [
        {
          role: 'system' as const,
          content: systemPrompt,
        },
        {
          role: 'user' as const,
          content: JSON.stringify(task.metadata),
        },
      ],
      temperature,
      maxTokens,
    };

    try {
      const response = await this.providerExecutor.execute(request);

      // Parse structured output if present (JSON tasks may return structured data)
      let output: Record<string, unknown> = { content: response.content };
      try {
        const parsed = JSON.parse(response.content);
        if (typeof parsed === 'object') {
          output = parsed as Record<string, unknown>;
        }
      } catch {
        // Not JSON — use raw content
      }

      return success(output);
    } catch (err: any) {
      return failure(err);
    }
  }

  // =========================================================================
  // Private: Adaptive Re-planning
  // =========================================================================

  /**
   * Handle failed tasks with adaptive re-planning:
   * 1. Retry with fallback model (cheaper model)
   * 2. If still fails, delegate to a different agent
   * 3. If all retries exhausted, mark as skip-able and continue
   */
  private async handleFailures(
    plan: MetaPlan,
    failedTasks: DecomposedTask[],
    results: Map<string, unknown>
  ): Promise<boolean> {
    let anyRecovered = false;

    for (const task of failedTasks) {
      if (task.retryCount >= this.config.maxRetriesPerTask) {
        // Max retries exhausted — skip this task
        results.set(task.id, { skipped: true, reason: 'Max retries exceeded' });
        continue;
      }

      task.retryCount++;

      // Fallback: use cheaper model
      const fallbackModels: Record<string, string> = {
        'claude-opus-4-20250514': 'claude-sonnet-4-20250514',
        'claude-sonnet-4-20250514': 'gpt-4o',
        'gpt-4o': 'deepseek-chat',
        'deepseek-chat': 'gemini-2.0-flash',
      };

      const newModel = fallbackModels[task.model || ''] || 'deepseek-chat';
      task.model = newModel;
      task.provider = newModel.split('-')[0];

      await this.emitEvent('task:retrying', {
        planId: plan.id,
        taskId: task.id,
        retryCount: task.retryCount,
        newModel: task.model,
      });

      // Retry with fallback model
      const retryResult = await this.executeTask(task, plan);
      if (retryResult.success) {
        results.set(task.id, retryResult.value);
        this.metrics.totalTasksCompleted++;
        anyRecovered = true;

        // Persist checkpoint so on-disk state reflects the recovery.
        // Pass the live results map so createCheckpoint correctly marks
        // this recovered task as completed.
        await this.createCheckpoint(plan, results);

        await this.emitEvent('task:recovered', {
          planId: plan.id,
          taskId: task.id,
          retryCount: task.retryCount,
        });
      }
    }

    return anyRecovered;
  }

  // =========================================================================
  // Private: DAG Operations
  // =========================================================================

  /**
   * Topological sort of tasks into execution levels.
   * Tasks within the same level can run in parallel.
   */
  private topologicalSort(tasks: DecomposedTask[]): DecomposedTask[][] {
    const levels: DecomposedTask[][] = [];
    const taskMap = new Map(tasks.map(t => [t.id, t]));
    const inDegree = new Map(tasks.map(t => [t.id, t.dependsOn.length]));
    const processed = new Set<string>();

    while (processed.size < tasks.length) {
      const level = tasks.filter(
        t => !processed.has(t.id) && (inDegree.get(t.id) || 0) === 0
      );

      if (level.length === 0) break; // Cycle or error

      for (const task of level) {
        processed.add(task.id);
        // Decrease in-degree for dependents
        for (const other of tasks) {
          if (other.dependsOn.includes(task.id)) {
            inDegree.set(other.id, (inDegree.get(other.id) || 1) - 1);
          }
        }
      }

      levels.push(level);
    }

    return levels;
  }

  // =========================================================================
  // Private: Checkpointing
  // =========================================================================

  private setPlanPhase(planId: string, phase: MetaPlanPhase): void {
    const plan = this.plans.get(planId);
    if (plan) {
      plan.phase = phase;
    }
  }

  private async createCheckpoint(
    plan: MetaPlan,
    /**
     * Optional results map from the active execution method.
     * During executeWithFanOut / executeWithBatch / executeLevelByLevel,
     * a local `results` variable is populated. If not provided here,
     * falls back to `plan.results` (which is only assigned at the end
     * of execute()). Without this, checkpoint writes during execution
     * would never mark tasks as completed.
     */
    executionResults?: Map<string, unknown>
  ): Promise<void> {
    const agents = this.agentRegistry.listAgents();
    const tasks = plan.subTasks;
    // Use the live execution results if available, otherwise fall back
    // to plan.results (which is empty during active execution).
    const results = executionResults || plan.results;

    const agentStates: Record<string, any> = {};
    for (const agent of agents) {
      agentStates[agent.id] = {
        id: agent.id,
        status: agent.status,
        currentTask: agent.currentTask,
        tasksCompleted: agent.metrics.tasksCompleted,
        tasksFailed: agent.metrics.tasksFailed,
        lastHeartbeat: agent.lastHeartbeat,
      };
    }

    const taskStates: Record<string, any> = {};
    for (const task of tasks) {
      const isCompleted = results.has(task.id);
      taskStates[task.id] = {
        id: task.id,
        status: isCompleted ? 'completed' : task.retryCount > 0 ? 'running' : 'pending',
        type: task.type,
        priority: task.priority,
        retryCount: task.retryCount,
        createdAt: new Date(plan.createdAt).toISOString(),
      };
    }

    await this.recoveryOrchestrator.createCheckpoint(
      plan.id,
      plan.phase as SwarmPhase,
      agentStates,
      taskStates,
      {},
      plan.error
    );
  }

  private async startCheckpointing(plan: MetaPlan): Promise<void> {
    await this.recoveryOrchestrator.startAutoCheckpoint(
      plan.id,
      async () => {
        const agents = this.agentRegistry.listAgents();
        const tasks = plan.subTasks;

        const agentStates: Record<string, any> = {};
        for (const agent of agents) {
          agentStates[agent.id] = {
            id: agent.id,
            status: agent.status,
            currentTask: agent.currentTask,
            tasksCompleted: agent.metrics.tasksCompleted,
            tasksFailed: agent.metrics.tasksFailed,
            lastHeartbeat: agent.lastHeartbeat,
          };
        }

        const completedCount = plan.results.size;
        const taskStates: Record<string, any> = {};
        for (const task of tasks) {
          const isCompleted = plan.results.has(task.id);
          taskStates[task.id] = {
            id: task.id,
            status: isCompleted ? 'completed' : 'running',
            type: task.type,
            priority: task.priority,
            retryCount: task.retryCount,
            createdAt: new Date(plan.createdAt).toISOString(),
          };
        }

        return {
          phase: plan.phase as SwarmPhase,
          agents: agentStates,
          tasks: taskStates,
          partialResults: {
            completedCount,
            totalCount: tasks.length,
          },
        };
      }
    );
  }

  // =========================================================================
  // Private: Utilities
  // =========================================================================

  private chunkArray<T>(arr: T[], size: number): T[][] {
    const chunks: T[][] = [];
    for (let i = 0; i < arr.length; i += size) {
      chunks.push(arr.slice(i, i + size));
    }
    return chunks;
  }

  private async emitEvent(type: string, data: Record<string, unknown>): Promise<void> {
    if (!this.config.emitEvents) return;

    try {
      await globalEventBus.emit(
        EventBus.createEvent(type as any, 'meta-planner', data)
      );
    } catch {
      // Events are best-effort
    }
  }
}

// =============================================================================
// Factory
// =============================================================================

export function createMetaPlanner(
  modelRouter: ModelRouter,
  agentRegistry: AgentRegistry,
  config?: Partial<MetaPlannerConfig>,
  dagEngine?: DAGEngine,
  recoveryOrchestrator?: SwarmRecoveryOrchestrator,
  costController?: CostController,
  tokenCounter?: TokenCounter,
  fanOutDispatcher?: FanOutDispatcher,
  batchExecutor?: BatchExecutor,
  resultAggregator?: ResultAggregator,
  factChecker?: FactChecker,
  synthesisOrchestrator?: SynthesisOrchestrator,
  expertMode?: ExpertMode
): MetaPlanner {
  return new MetaPlanner(
    modelRouter,
    agentRegistry,
    config,
    dagEngine,
    recoveryOrchestrator,
    costController,
    tokenCounter,
    fanOutDispatcher,
    batchExecutor,
    resultAggregator,
    factChecker,
    synthesisOrchestrator,
    expertMode
  );
}
