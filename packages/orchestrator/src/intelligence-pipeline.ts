/**
 * Intelligence Pipeline — Agent Self-Improvement Pipeline
 *
 * Adapted from ruflo-main's SONA optimizer + EWC++ consolidation +
 * SAFLA neural patterns (retrieve → judge → distill → consolidate).
 *
 * Orchestrates the full learning cycle:
 *   RETRIEVE → JUDGE → DISTILL → CONSOLIDATE
 *
 * Each step feeds into the next, enabling agents to continuously
 * improve from experience without catastrophic forgetting.
 */

import { SONANeuralOptimizer, TrajectoryOutcome, RoutingSuggestion } from './sona-optimizer.js';
import { EWCConsolidator, ConsolidationResult } from './ewc-consolidation.js';
import { HNSWIndex, HNSWSearchResult } from './hnsw-vector-search.js';
import { QLearningRouter, RouteDecision } from './q-learning-router.js';
import {
  GraphBuilder,
  GraphEngine,
  createGraphEngine,
} from '@optimus/graph-reasoning';

// ============================================================================
// Types
// ============================================================================

export interface PipelineConfig {
  /** Min pattern confidence to store — default 0.5 */
  minConfidence: number;
  /** Whether to auto-consolidate after each distill — default true */
  autoConsolidate: boolean;
  /** Embedding dimension for memory vectors — default 384 */
  embeddingDim: number;
  /** Pipeline name for logging — default 'main' */
  name: string;
  /** Whether to enable graph-based planning — default true */
  enableGraphPlanning: boolean;
}

export interface PipelineContext {
  task: string;
  agent: string;
  outcome: 'success' | 'failure' | 'partial';
  embedding?: number[];
  metadata?: Record<string, unknown>;
}

/** A planned sub-task within the pipeline */
export interface PlannedGraphTask {
  id: string;
  description: string;
  priority: 'critical' | 'high' | 'normal' | 'low';
  order: number;
  dependsOn: string[];
  estimatedCost: number;
  requiredCapabilities: string[];
}

/** The graph-based plan for a complex task */
export interface GraphPlan {
  planId: string;
  goal: string;
  tasks: PlannedGraphTask[];
  topologicalOrder: string[];
  hasCycles: boolean;
  criticalPath: string[];
  estimatedTotalCost: number;
}

export interface PipelineResult {
  success: boolean;
  suggestion: RoutingSuggestion | null;
  consolidation: ConsolidationResult | null;
  searchResults: HNSWSearchResult[];
  graphPlan: GraphPlan | null;
  metrics: {
    retrieveDuration: number;
    judgeDuration: number;
    distillDuration: number;
    consolidateDuration: number;
    planDuration: number;
    totalDuration: number;
  };
}

export interface PipelineStats {
  totalCycles: number;
  successfulCycles: number;
  patternsLearned: number;
  avgRetrieveMs: number;
  avgJudgeMs: number;
  avgDistillMs: number;
  avgConsolidateMs: number;
  avgPlanMs: number;
  graphStats: {
    nodeCount: number;
    edgeCount: number;
    avgDegree: number;
    density: number;
    componentCount: number;
  };
  sonaStats: ReturnType<SONANeuralOptimizer['getStats']>;
  ewcStats: ReturnType<EWCConsolidator['getStats']>;
  hnswStats: ReturnType<HNSWIndex['getStats']>;
  qlStats: Record<string, number>;
}

// ============================================================================
// Default Config
// ============================================================================

const DEFAULT_PIPELINE_CONFIG: PipelineConfig = {
  minConfidence: 0.5,
  autoConsolidate: true,
  embeddingDim: 384,
  name: 'main',
  enableGraphPlanning: true,
};

// ============================================================================
// Intelligence Pipeline
// ============================================================================

export class IntelligencePipeline {
  private config: PipelineConfig;
  private sona: SONANeuralOptimizer;
  private ewc: EWCConsolidator;
  private hnsw: HNSWIndex;
  private ql: QLearningRouter;
  private graphEngine: GraphEngine;
  private graphBuilder: GraphBuilder;

  private totalCycles = 0;
  private successfulCycles = 0;
  private totalRetrieveMs = 0;
  private totalJudgeMs = 0;
  private totalDistillMs = 0;
  private totalConsolidateMs = 0;
  private totalPlanMs = 0;

  constructor(
    config?: Partial<PipelineConfig>,
    sona?: SONANeuralOptimizer,
    ewc?: EWCConsolidator,
    hnsw?: HNSWIndex,
    ql?: QLearningRouter,
    graphEngine?: GraphEngine,
    graphBuilder?: GraphBuilder
  ) {
    this.config = { ...DEFAULT_PIPELINE_CONFIG, ...config };
    this.sona = sona || new SONANeuralOptimizer();
    this.ewc = ewc || new EWCConsolidator({ dimensions: this.config.embeddingDim });
    this.hnsw = hnsw || new HNSWIndex();
    this.ql = ql || new QLearningRouter();

    // Initialize graph components for GRAPH_PLAN step
    this.graphBuilder = graphBuilder || new GraphBuilder('pipeline-tasks', 'task-graph');
    this.graphEngine = graphEngine || createGraphEngine(this.graphBuilder);
  }

  /**
   * Run the full intelligence pipeline:
   *   GRAPH_PLAN → RETRIEVE → JUDGE → DISTILL → CONSOLIDATE
   *
   * 0. GRAPH_PLAN  — Decompose task using graph-based dependency ordering
   * 1. RETRIEVE   — Search HNSW for similar past experiences
   * 2. JUDGE      — Get SONA routing suggestion + Q-Learning decision
   * 3. DISTILL    — Learn from trajectory outcome via SONA optimizer
   * 4. CONSOLIDATE — EWC++ consolidation to prevent forgetting
   */
  async run(ctx: PipelineContext): Promise<PipelineResult> {
    const startTime = performance.now();

    // ── Step 0: GRAPH_PLAN — Decompose task with graph-based planning ────
    const planStart = performance.now();
    let graphPlan: GraphPlan | null = null;
    if (this.config.enableGraphPlanning) {
      graphPlan = this.graphPlan(ctx.task, ctx.metadata as Record<string, string[]> | undefined);
    }
    const planDuration = performance.now() - planStart;

    // ── Step 1: RETRIEVE — Search HNSW memory for similar past experiences ──
    const retrieveStart = performance.now();
    const searchResults = ctx.embedding
      ? this.hnsw.searchWithVector(ctx.embedding, 5)
      : [];
    const retrieveDuration = performance.now() - retrieveStart;

    // ── Step 2: JUDGE — Get routing suggestion and Q-Learning decision ──────
    const judgeStart = performance.now();
    const suggestion = this.sona.getRoutingSuggestion(ctx.task);
    this.ql.route(ctx.task); // Updates Q-Learning state
    const judgeDuration = performance.now() - judgeStart;

    // ── Step 3: DISTILL — Learn from outcome via SONA ──────────────────────
    const distillStart = performance.now();
    const outcome: TrajectoryOutcome = {
      trajectoryId: `${this.config.name}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      task: ctx.task,
      agent: ctx.agent,
      success: ctx.outcome === 'success',
      steps: [],
      duration: 0,
    };
    const learnResult = this.sona.processTrajectoryOutcome(outcome);
    this.ql.update(ctx.task, ctx.agent, ctx.outcome === 'success' ? 1 : -1);
    const distillDuration = performance.now() - distillStart;

    // ── Step 4: CONSOLIDATE — EWC++ to prevent catastrophic forgetting ─────
    const consolidateStart = performance.now();
    let consolidation: ConsolidationResult | null = null;
    if (this.config.autoConsolidate && ctx.embedding) {
      consolidation = this.ewc.consolidate([
        {
          id: learnResult.patternKey || ctx.task,
          embedding: ctx.embedding.slice(0, this.config.embeddingDim),
          type: ctx.outcome,
          description: ctx.task,
        },
      ]);
    }
    const consolidateDuration = performance.now() - consolidateStart;

    // Store in HNSW for future retrieval
    if (ctx.embedding && learnResult.learned) {
      this.hnsw.insert(
        learnResult.patternKey || `${ctx.task}-${Date.now()}`,
        ctx.embedding.slice(0, this.config.embeddingDim),
        {
          task: ctx.task,
          agent: ctx.agent,
          outcome: ctx.outcome,
          confidence: learnResult.confidence,
          suggestion: suggestion.agent,
          timestamp: Date.now(),
        }
      );
    }

    // Update metrics
    this.totalCycles++;
    if (ctx.outcome === 'success') this.successfulCycles++;
    this.totalPlanMs += planDuration;
    this.totalRetrieveMs += retrieveDuration;
    this.totalJudgeMs += judgeDuration;
    this.totalDistillMs += distillDuration;
    this.totalConsolidateMs += consolidateDuration;

    const totalDuration = performance.now() - startTime;

    return {
      success: learnResult.learned,
      suggestion,
      consolidation,
      searchResults,
      graphPlan,
      metrics: {
        retrieveDuration,
        judgeDuration,
        distillDuration,
        consolidateDuration,
        planDuration,
        totalDuration,
      },
    };
  }

  // ===========================================================================
  // GRAPH_PLAN Step — Graph-Based Task Decomposition
  // ===========================================================================

  /**
   * Decompose a complex task into dependency-ordered sub-tasks using the
   * GraphEngine. Uses topological sort to establish execution order and
   * Dijkstra to find the critical path through the dependency graph.
   *
   * This implements the GRAPH_PLAN step of the pipeline, which runs BEFORE
   * RETRIEVE to establish the execution plan.
   *
   * The graph is built from explicit dependency edges between sub-tasks.
   * As the pipeline processes more tasks, it learns which sub-tasks
   * typically depend on which, creating a growing dependency graph.
   *
   * @param goal          — The high-level task to decompose
   * @param subTaskDeps   — Optional explicit dependency map:
   *                        { subTaskId: ['dependencyId', ...] }
   */
  graphPlan(goal: string, subTaskDeps?: Record<string, string[]>): GraphPlan {
    // Clear and rebuild the task graph
    this.graphBuilder = new GraphBuilder(`plan-${Date.now()}`, 'task-graph');
    this.graphEngine = createGraphEngine(this.graphBuilder);

    const tasks: PlannedGraphTask[] = [];
    const subTasks = subTaskDeps
      ? Object.keys(subTaskDeps)
      : this.decomposeTask(goal);

    // Build graph nodes for each sub-task
    for (let i = 0; i < subTasks.length; i++) {
      const taskId = `task-${i + 1}`;
      const deps = subTaskDeps?.[subTasks[i]] || [];

      // Add as graph node
      this.graphBuilder.addNode({
        id: taskId,
        type: 'module',
        name: subTasks[i],
        filePath: goal,
        metadata: { index: i, dependencies: deps },
      });
    }

    // Add dependency edges
    for (let i = 0; i < subTasks.length; i++) {
      const taskId = `task-${i + 1}`;
      const deps = subTaskDeps?.[subTasks[i]] || [];

      for (const dep of deps) {
        const depIndex = subTasks.indexOf(dep);
        if (depIndex >= 0) {
          const depId = `task-${depIndex + 1}`;
          this.graphBuilder.addEdge({
            source: depId,
            target: taskId,
            type: 'depends_on',
            metadata: { weight: 1 },
          });
        }
      }
    }

    // Run topological sort to determine execution order
    const topoResult = this.graphEngine.topologicalSort();

    // Construct the plan tasks
    for (let i = 0; i < subTasks.length; i++) {
      const taskId = `task-${i + 1}`;
      const deps = subTaskDeps?.[subTasks[i]] || [];
      const depIds = deps
        .map(d => {
          const idx = subTasks.indexOf(d);
          return idx >= 0 ? `task-${idx + 1}` : undefined;
        })
        .filter((id): id is string => id !== undefined);

      tasks.push({
        id: taskId,
        description: subTasks[i],
        priority: i === 0 ? 'high' : 'normal',
        order: topoResult.sorted.indexOf(taskId) >= 0
          ? topoResult.sorted.indexOf(taskId)
          : i,
        dependsOn: depIds,
        estimatedCost: 10 * (depIds.length + 1),
        requiredCapabilities: [],
      });
    }

    // Sort tasks by topological order
    tasks.sort((a, b) => a.order - b.order);

    // Find the critical path: longest dependency chain
    let criticalPath: string[] = [];
    if (tasks.length > 0) {
      const firstTask = tasks.find(t => t.dependsOn.length === 0) || tasks[0];
      const lastTask = tasks[tasks.length - 1];
      const pathResult = this.graphEngine.dependencyChain(
        `task-${subTasks.indexOf(firstTask.description) + 1}`,
        `task-${subTasks.indexOf(lastTask.description) + 1}`
      );
      criticalPath = pathResult.found ? pathResult.path : [];
    }

    return {
      planId: `plan-${Date.now()}`,
      goal,
      tasks,
      topologicalOrder: topoResult.sorted,
      hasCycles: topoResult.hasCycle,
      criticalPath,
      estimatedTotalCost: tasks.reduce((sum, t) => sum + t.estimatedCost, 0),
    };
  }

  /**
   * Decompose a high-level task into sub-tasks.
   * Uses simple heuristic splitting — in production, this would use an LLM
   * or the AgentRuntime's planner for deeper decomposition.
   */
  private decomposeTask(goal: string): string[] {
    // Simple heuristic: split on common connectors
    const separators = [', and then ', ', then ', ' and ', ', '];
    for (const sep of separators) {
      if (goal.includes(sep)) {
        return goal.split(sep).map(s => s.trim());
      }
    }

    // Single task — treat as monolithic
    return [goal];
  }

  /**
   * Run the RETRIEVE step only — query similar past experiences
   */
  retrieve(query: number[], k = 5): HNSWSearchResult[] {
    return this.hnsw.searchWithVector(query, k);
  }

  /**
   * Run the JUDGE step only — get routing suggestions
   */
  judge(task: string): { suggestion: RoutingSuggestion; qlDecision: RouteDecision } {
    return {
      suggestion: this.sona.getRoutingSuggestion(task),
      qlDecision: this.ql.route(task),
    };
  }

  /**
   * Run the DISTILL step only — learn from a single outcome
   */
  distill(outcome: TrajectoryOutcome): {
    learned: boolean;
    patternKey: string;
    confidence: number;
    keywordsExtracted: string[];
  } {
    return this.sona.processTrajectoryOutcome(outcome);
  }

  /**
   * Run the CONSOLIDATE step only — prevent forgetting
   */
  consolidate(
    patterns: { id: string; embedding: number[]; type: string; description?: string }[]
  ): ConsolidationResult {
    return this.ewc.consolidate(patterns);
  }

  /**
   * Apply temporal decay to all learned patterns
   */
  applyDecay(): { patternsDecayed: number; epsilon: number } {
    const patternsDecayed = this.sona.applyTemporalDecay();
    return { patternsDecayed, epsilon: this.ql.getStats().epsilon };
  }

  /**
   * Export pipeline state for persistence
   */
  exportState(): {
    sonaPatterns: ReturnType<SONANeuralOptimizer['exportPatterns']>;
    qlTable: ReturnType<QLearningRouter['export']>;
    hnswData: ReturnType<HNSWIndex['export']>;
    ewcConfig: { lambda: number; dimensions: number };
  } {
    return {
      sonaPatterns: this.sona.exportPatterns(),
      qlTable: this.ql.export(),
      hnswData: this.hnsw.export(),
      ewcConfig: {
        lambda: this.ewc.getLambda(),
        dimensions: (this.ewc as any).config?.dimensions || 384,
      },
    };
  }

  /**
   * Import pipeline state from persistence
   */
  importState(state: {
    sonaPatterns?: ReturnType<SONANeuralOptimizer['exportPatterns']>;
    qlTable?: ReturnType<QLearningRouter['export']>;
    hnswData?: ReturnType<HNSWIndex['export']>;
  }): void {
    if (state.sonaPatterns) this.sona.importPatterns(state.sonaPatterns as any);
    if (state.qlTable) this.ql.import(state.qlTable);
    if (state.hnswData) this.hnsw.import(state.hnswData);
  }

  /**
   * Get comprehensive pipeline statistics
   */
  getStats(): PipelineStats {
    const graphStats = this.graphEngine.getStats();
    return {
      totalCycles: this.totalCycles,
      successfulCycles: this.successfulCycles,
      patternsLearned: this.sona.getStats().totalPatterns,
      avgRetrieveMs: this.totalCycles > 0 ? this.totalRetrieveMs / this.totalCycles : 0,
      avgJudgeMs: this.totalCycles > 0 ? this.totalJudgeMs / this.totalCycles : 0,
      avgDistillMs: this.totalCycles > 0 ? this.totalDistillMs / this.totalCycles : 0,
      avgConsolidateMs: this.totalCycles > 0 ? this.totalConsolidateMs / this.totalCycles : 0,
      avgPlanMs: this.totalCycles > 0 ? this.totalPlanMs / this.totalCycles : 0,
      graphStats: {
        nodeCount: graphStats.nodeCount,
        edgeCount: graphStats.edgeCount,
        avgDegree: graphStats.avgDegree,
        density: graphStats.density,
        componentCount: graphStats.componentCount,
      },
      sonaStats: this.sona.getStats(),
      ewcStats: this.ewc.getStats(),
      hnswStats: this.hnsw.getStats(),
      qlStats: this.ql.getStats(),
    };
  }

  /**
   * Reset all pipeline state
   */
  reset(): void {
    this.sona.reset();
    this.ewc.clear();
    this.hnsw.clear();
    this.ql.reset();
    this.totalCycles = 0;
    this.successfulCycles = 0;
    this.totalRetrieveMs = 0;
    this.totalJudgeMs = 0;
    this.totalDistillMs = 0;
    this.totalConsolidateMs = 0;
  }

  // Accessors for sub-modules
  getSONA(): SONANeuralOptimizer {
    return this.sona;
  }

  getEWC(): EWCConsolidator {
    return this.ewc;
  }

  getHNSW(): HNSWIndex {
    return this.hnsw;
  }

  getQL(): QLearningRouter {
    return this.ql;
  }

  getGraphEngine(): GraphEngine {
    return this.graphEngine;
  }

  getGraphBuilder(): GraphBuilder {
    return this.graphBuilder;
  }
}

// ============================================================================
// Factory
// ============================================================================

export function createIntelligencePipeline(
  config?: Partial<PipelineConfig>,
  sona?: SONANeuralOptimizer,
  ewc?: EWCConsolidator,
  hnsw?: HNSWIndex,
  ql?: QLearningRouter
): IntelligencePipeline {
  return new IntelligencePipeline(config, sona, ewc, hnsw, ql);
}
