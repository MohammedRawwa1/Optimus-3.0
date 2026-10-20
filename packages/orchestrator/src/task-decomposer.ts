/**
 * TaskDecomposer — LLM-powered goal decomposition engine
 *
 * Takes a high-level user goal and decomposes it into a DAG of sub-tasks
 * using an LLM call. Each sub-task is assigned the optimal agent role
 * and LLM provider based on capability requirements.
 *
 * This is the core intelligence layer of MIMO 3.0's MetaPlanner,
 * enabling dynamic, context-aware task breakdown for 300+ agent swarms.
 *
 * Adapted from:
 * - UPGRADE-PLAN-2026.md Section 4.1 — MetaPlanner code template
 * - Kimi K2.6 DAG decomposition pattern (functional equivalent)
 * - Existing DAGEngine/DAGDefinition types from @optimus/workflow-engine
 */

import {
  EventBus,
  globalEventBus,
  type TaskPriority,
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
import { ModelRouter, ProviderExecutor, type LLMRequest } from './providers.js';

// =============================================================================
// Types
// =============================================================================

/**
 * A single decomposed task from the LLM planner
 */
export interface DecomposedTask {
  id: string;
  type: string;
  title: string;
  description: string;
  priority: TaskPriority;
  /** IDs of tasks that must complete before this one */
  dependsOn: string[];
  /** Capabilities required to execute this task */
  requiredCapabilities: string[];
  /** Estimated tokens this task will consume */
  estimatedTokens?: number;
  /** Assigned agent (filled by MetaPlanner) */
  assignedAgent?: string;
  /** Provider for this task (filled by MetaPlanner) */
  provider?: string;
  /** Model for this task (filled by MetaPlanner) */
  model?: string;
  /** Retry count (for adaptive re-planning) */
  retryCount: number;
  /** Additional metadata */
  metadata: Record<string, unknown>;
}

/**
 * Result of task decomposition
 */
export interface DecompositionResult {
  /** The original goal */
  goal: string;
  /** Decomposed sub-tasks */
  tasks: DecomposedTask[];
  /** Strategy detected for execution */
  strategy: 'fan-out' | 'batch' | 'dynamic';
  /** Estimated total cost in USD */
  estimatedCost: number;
  /** Estimated duration in ms */
  estimatedDuration: number;
  /** The LLM's reasoning (for transparency) */
  reasoning: string;
}

/**
 * Configuration for the TaskDecomposer
 */
export interface TaskDecomposerConfig {
  /** Model to use for decomposition (cheap model recommended) */
  decompositionModel: string;
  /** Max sub-tasks per decomposition */
  maxSubtasks: number;
  /** Whether to emit decomposition events */
  emitEvents: boolean;
  /** Enable automatic cost estimation */
  enableCostEstimation: boolean;
  /** Enable automatic strategy detection */
  enableStrategyDetection: boolean;
}

// =============================================================================
// Prompt Template
// =============================================================================

const DECOMPOSITION_PROMPT = `You are an expert task planner for a multi-agent AI swarm system.
Your job is to decompose a high-level user goal into a DAG of sub-tasks.

For each sub-task, provide:
1. id: A unique identifier (e.g., "research-1", "code-1", "analyze-1")
2. type: The type of task ('research' | 'analysis' | 'code' | 'review' | 'data' | 'write' | 'test')
3. title: A short, descriptive title
4. description: What this sub-task should accomplish (1-2 sentences)
5. priority: 'critical' | 'high' | 'normal' | 'low'
6. dependsOn: Array of task IDs that must complete first (empty array for independent tasks)
7. requiredCapabilities: Array of capabilities needed (e.g., "web-search", "code-generation", "data-analysis", "summarization")
8. estimatedTokens: Estimated token consumption (input + output, roughly)
9. metadata: Additional context needed for execution

Rules:
- Tasks that don't depend on each other can run in PARALLEL
- Tasks that depend on others must wait for dependencies
- Break the goal into the SMALLEST meaningful sub-tasks
- All tasks together should accomplish the COMPLETE goal
- Include a final "synthesis" or "output" task that combines results
- Max tasks: {maxSubtasks}

Output as JSON:
{
  "tasks": [...],
  "reasoning": "Brief explanation of the decomposition strategy"
}`;

// =============================================================================
// Task Cost Estimation
// =============================================================================

/** Estimated cost per 1K tokens by task type (USD) */
const TASK_COST_ESTIMATES: Record<string, { inputPer1K: number; outputPer1K: number; baseTokens: number }> = {
  research: { inputPer1K: 0.00015, outputPer1K: 0.0006, baseTokens: 2000 },
  analysis: { inputPer1K: 0.00015, outputPer1K: 0.0006, baseTokens: 3000 },
  code: { inputPer1K: 0.00015, outputPer1K: 0.0006, baseTokens: 4000 },
  review: { inputPer1K: 0.00015, outputPer1K: 0.0006, baseTokens: 2000 },
  data: { inputPer1K: 0.00015, outputPer1K: 0.0006, baseTokens: 1500 },
  write: { inputPer1K: 0.00015, outputPer1K: 0.0006, baseTokens: 3000 },
  test: { inputPer1K: 0.00015, outputPer1K: 0.0006, baseTokens: 2000 },
};

// =============================================================================
// Task Decomposer
// =============================================================================

export class TaskDecomposer {
  private config: TaskDecomposerConfig;
  private providerExecutor: ProviderExecutor;

  constructor(
    private modelRouter: ModelRouter,
    config?: Partial<TaskDecomposerConfig>
  ) {
    this.config = {
      decompositionModel: 'deepseek-chat', // Cheap model — decomposing doesn't need expensive reasoning
      maxSubtasks: 20,
      emitEvents: true,
      enableCostEstimation: true,
      enableStrategyDetection: true,
      ...config,
    };
    this.providerExecutor = new ProviderExecutor(this.modelRouter);
  }

  /**
   * Decompose a high-level goal into sub-tasks using LLM-powered planning.
   */
  async decompose(
    goal: string,
    context?: Record<string, unknown>
  ): Promise<DecompositionResult> {
    const startTime = Date.now();

    if (this.config.emitEvents) {
      await globalEventBus.emit(
        EventBus.createEvent('system:info' as any, 'task-decomposer', {
          event: 'planner:decomposing',
          goal,
          contextKeys: context ? Object.keys(context) : [],
          maxSubtasks: this.config.maxSubtasks,
        })
      );
    }

    // Build the prompt with context
    const contextStr = context
      ? `\nAdditional context: ${JSON.stringify(context, null, 2)}`
      : '';

    const prompt = DECOMPOSITION_PROMPT
      .replace('{maxSubtasks}', String(this.config.maxSubtasks))
      + `\n\nGoal: ${goal}${contextStr}`;

    // Call the LLM for decomposition
    const request: LLMRequest = {
      model: this.config.decompositionModel,
      messages: [
        { role: 'system', content: 'You are a precise task planner. Always output valid JSON.' },
        { role: 'user', content: prompt },
      ],
      temperature: 0.3, // Low temperature for consistent planning
      maxTokens: 4096,
    };

    let response;
    try {
      response = await this.providerExecutor.execute(request);
    } catch (err: any) {
      // Fallback: if LLM call fails, create a simple single-task decomposition
      const fallbackResult = this.createFallbackDecomposition(goal, err.message);
      if (this.config.emitEvents) {
        await globalEventBus.emit(
          EventBus.createEvent('system:warn' as any, 'task-decomposer', {
            event: 'planner:fallback',
            goal,
            error: err.message,
            taskCount: fallbackResult.tasks.length,
          })
        );
      }
      return fallbackResult;
    }

    // Parse the LLM response
    let parsed: { tasks?: any[]; reasoning?: string };
    try {
      parsed = JSON.parse(this.extractJson(response.content));
    } catch {
      // JSON parse failed — fallback to simple decomposition
      return this.createFallbackDecomposition(goal, 'Failed to parse LLM response');
    }

    if (!parsed.tasks || !Array.isArray(parsed.tasks)) {
      return this.createFallbackDecomposition(goal, 'No tasks in LLM response');
    }

    // Map parsed tasks to DecomposedTask interface
    const tasks: DecomposedTask[] = parsed.tasks.slice(0, this.config.maxSubtasks).map((t: any) => ({
      id: t.id || `task-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type: t.type || 'analysis',
      title: t.title || 'Untitled task',
      description: t.description || '',
      priority: t.priority || 'normal',
      dependsOn: t.dependsOn || [],
      requiredCapabilities: t.requiredCapabilities || [],
      estimatedTokens: t.estimatedTokens || 1000,
      retryCount: 0,
      metadata: t.metadata || {},
    }));

    // Detect execution strategy
    const strategy = this.detectStrategy(tasks);

    // Estimate costs
    const estimatedCost = this.config.enableCostEstimation
      ? tasks.reduce((sum, t) => sum + this.estimateTaskCost(t), 0)
      : 0;

    // Estimate duration
    const estimatedDuration = this.estimateDuration(tasks) * 5000; // ~5s per level

    const result: DecompositionResult = {
      goal,
      tasks,
      strategy,
      estimatedCost,
      estimatedDuration,
      reasoning: parsed.reasoning || 'No reasoning provided',
    };

    if (this.config.emitEvents) {
      await globalEventBus.emit(
        EventBus.createEvent('system:info' as any, 'task-decomposer', {
          event: 'planner:decomposed',
          goal,
          taskCount: tasks.length,
          strategy,
          estimatedCost,
          estimatedDuration,
          processingTime: Date.now() - startTime,
        })
      );
    }

    return result;
  }

  /**
   * Convert DecomposedTasks to a DAGDefinition compatible with the workflow-engine.
   */
  toDagDefinition(
    id: string,
    name: string,
    tasks: DecomposedTask[]
  ): DAGDefinition {
    const nodes: DAGNode[] = tasks.map((t) => ({
      id: t.id,
      name: t.title,
      type: 'task',
      config: {
        priority: t.priority,
        requiredCapabilities: t.requiredCapabilities,
        estimatedTokens: t.estimatedTokens,
        assignedAgent: t.assignedAgent,
        provider: t.provider,
        model: t.model,
        retryCount: t.retryCount,
        ...t.metadata,
      },
      input: { description: t.description },
      timeout: t.type === 'code' ? 120000 : 60000,
      retryAttempts: 3,
      metadata: { type: t.type, source: 'meta-planner' },
    }));

    const edges: DAGEdge[] = [];
    for (const task of tasks) {
      for (const dep of task.dependsOn) {
        edges.push({
          from: dep,
          to: task.id,
          condition: 'success',
        });
      }
    }

    return {
      id,
      name,
      description: `Decomposed plan: ${name}`,
      nodes,
      edges,
      metadata: {
        totalTasks: tasks.length,
        independentTasks: tasks.filter(t => t.dependsOn.length === 0).length,
        generatedAt: new Date().toISOString(),
      },
    };
  }

  /**
   * Update configuration at runtime
   */
  updateConfig(update: Partial<TaskDecomposerConfig>): void {
    this.config = { ...this.config, ...update };
  }

  /**
   * Get current configuration
   */
  getConfig(): TaskDecomposerConfig {
    return { ...this.config };
  }

  // =========================================================================
  // Private Helpers
  // =========================================================================

  /**
   * Extract JSON from LLM response (handles markdown code fences)
   */
  private extractJson(content: string): string {
    // Try to extract JSON from markdown code blocks
    const jsonMatch = content.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (jsonMatch) {
      return jsonMatch[1].trim();
    }
    // Try to find a JSON-like structure directly
    const braceMatch = content.match(/(\{[\s\S]*\})/);
    if (braceMatch) {
      return braceMatch[1].trim();
    }
    return content;
  }

  /**
   * Detect the execution strategy based on task dependencies
   */
  private detectStrategy(tasks: DecomposedTask[]): 'fan-out' | 'batch' | 'dynamic' {
    if (!this.config.enableStrategyDetection) return 'fan-out';

    const independentTasks = tasks.filter(t => t.dependsOn.length === 0).length;
    const independentRatio = independentTasks / tasks.length;

    // If >70% are independent, use fan-out (max parallelism)
    if (independentRatio > 0.7) return 'fan-out';

    // If all tasks are of the same type, use batch
    const types = new Set(tasks.map(t => t.type));
    if (types.size === 1) return 'batch';

    // Otherwise, use dynamic (adaptive)
    return 'dynamic';
  }

  /**
   * Estimate the cost of a single task in USD
   */
  private estimateTaskCost(task: DecomposedTask): number {
    const estimates = TASK_COST_ESTIMATES[task.type] || TASK_COST_ESTIMATES.analysis;
    const totalTokens = task.estimatedTokens || estimates.baseTokens;

    // Assume ~70% input, ~30% output tokens
    const inputTokens = totalTokens * 0.7;
    const outputTokens = totalTokens * 0.3;

    return (
      (inputTokens / 1000) * estimates.inputPer1K +
      (outputTokens / 1000) * estimates.outputPer1K
    );
  }

  /**
   * Estimate the number of execution levels (parallel stages)
   */
  private estimateDuration(tasks: DecomposedTask[]): number {
    // Compute the longest dependency chain
    const depths = new Map<string, number>();

    const getDepth = (taskId: string): number => {
      if (depths.has(taskId)) return depths.get(taskId)!;

      const task = tasks.find(t => t.id === taskId);
      if (!task || task.dependsOn.length === 0) {
        depths.set(taskId, 1);
        return 1;
      }

      const maxDepDepth = Math.max(
        ...task.dependsOn.map(dep => getDepth(dep)),
        0
      );
      depths.set(taskId, maxDepDepth + 1);
      return depths.get(taskId)!;
    };

    let maxLevels = 0;
    for (const task of tasks) {
      maxLevels = Math.max(maxLevels, getDepth(task.id));
    }

    return maxLevels;
  }

  /**
   * Create a fallback decomposition when LLM is unavailable
   */
  private createFallbackDecomposition(
    goal: string,
    reason: string
  ): DecompositionResult {
    const tasks: DecomposedTask[] = [
      {
        id: 'research-1',
        type: 'research',
        title: `Research: ${goal.slice(0, 80)}`,
        description: `Research and gather information about: ${goal}`,
        priority: 'high',
        dependsOn: [],
        requiredCapabilities: ['web-search', 'data-analysis'],
        estimatedTokens: 3000,
        retryCount: 0,
        metadata: { fallback: true },
      },
      {
        id: 'analyze-1',
        type: 'analysis',
        title: 'Analyze findings',
        description: 'Analyze the research findings and identify key insights',
        priority: 'high',
        dependsOn: ['research-1'],
        requiredCapabilities: ['data-analysis', 'summarization'],
        estimatedTokens: 2000,
        retryCount: 0,
        metadata: { fallback: true },
      },
      {
        id: 'synthesize-1',
        type: 'write',
        title: 'Synthesize output',
        description: 'Synthesize all findings into a comprehensive response',
        priority: 'normal',
        dependsOn: ['analyze-1'],
        requiredCapabilities: ['summarization'],
        estimatedTokens: 2000,
        retryCount: 0,
        metadata: { fallback: true },
      },
    ];

    return {
      goal,
      tasks,
      strategy: 'dynamic',
      estimatedCost: 0.003,
      estimatedDuration: 30000,
      reasoning: `Fallback decomposition (${reason}): Created a simple research→analyze→synthesize pipeline.`,
    };
  }
}

// =============================================================================
// Factory
// =============================================================================

export function createTaskDecomposer(
  modelRouter: ModelRouter,
  config?: Partial<TaskDecomposerConfig>
): TaskDecomposer {
  return new TaskDecomposer(modelRouter, config);
}
