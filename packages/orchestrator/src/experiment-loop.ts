/**
 * Autonomous Experiment Loop — Think-Modify-Evaluate-Repeat cycle
 *
 * Adapted from autoresearch-master program.md experiment loop pattern.
 * Enables agents to autonomously iterate on improvements through
 * a structured experimentation lifecycle.
 */

import { Result, success, failure, EventBus, globalEventBus } from '@optimus/core';

// =============================================================================
// Types
// =============================================================================

export type ExperimentPhase = 'think' | 'modify' | 'evaluate' | 'decide';
export type ExperimentStatus = 'running' | 'passed' | 'failed' | 'discarded';

export interface ExperimentRun {
  id: string;
  tag: string;
  description: string;
  hypothesis: string;
  baseline: ExperimentMetrics;
  modifications: Modification[];
  results: ExperimentResult[];
  status: ExperimentStatus;
  startedAt: string;
  completedAt: string | null;
  duration: number;
}

export interface ExperimentMetrics {
  score: number;
  accuracy?: number;
  latency?: number;
  tokensUsed?: number;
  errorRate?: number;
  customMetrics?: Record<string, number>;
}

export interface Modification {
  target: string;
  change: string;
  rationale: string;
  author: string;
  timestamp: string;
}

export interface ExperimentResult {
  runId: string;
  iteration: number;
  metrics: ExperimentMetrics;
  delta: ExperimentMetrics;
  improved: boolean;
  timestamp: string;
}

// =============================================================================
// Experiment Loop
// =============================================================================

export class ExperimentLoop {
  private runs: Map<string, ExperimentRun> = new Map();
  private runCounter = 0;
  private maxRuns: number;

  constructor(maxRuns = 50) {
    this.maxRuns = maxRuns;
  }

  /**
   * Start a new experiment run
   */
  async startRun(params: {
    tag: string;
    description: string;
    hypothesis: string;
    baseline: ExperimentMetrics;
  }): Promise<ExperimentRun> {
    const id = `experiment-${++this.runCounter}-${Date.now().toString(36)}`;
    const run: ExperimentRun = {
      id,
      tag: params.tag,
      description: params.description,
      hypothesis: params.hypothesis,
      baseline: params.baseline,
      modifications: [],
      results: [],
      status: 'running',
      startedAt: new Date().toISOString(),
      completedAt: null,
      duration: 0,
    };

    this.runs.set(id, run);

    globalEventBus.emit(
      EventBus.createEvent('system:info', 'experiment-loop', {
        runId: id,
        tag: params.tag,
        baselineScore: params.baseline.score,
      })
    );

    return run;
  }

  /**
   * Record a modification (the 'modify' phase)
   */
  recordModification(runId: string, modification: Omit<Modification, 'timestamp'>): Result<Modification> {
    const run = this.runs.get(runId);
    if (!run) return failure(new Error(`Experiment run not found: ${runId}`));

    const mod: Modification = {
      ...modification,
      timestamp: new Date().toISOString(),
    };

    run.modifications.push(mod);
    return success(mod);
  }

  /**
   * Record a result (the 'evaluate' phase)
   */
  recordResult(runId: string, iteration: number, metrics: ExperimentMetrics): Result<ExperimentResult> {
    const run = this.runs.get(runId);
    if (!run) return failure(new Error(`Experiment run not found: ${runId}`));

    const result: ExperimentResult = {
      runId,
      iteration,
      metrics,
      delta: this.computeDelta(run.baseline, metrics),
      improved: metrics.score > run.baseline.score,
      timestamp: new Date().toISOString(),
    };

    run.results.push(result);

    globalEventBus.emit(
      EventBus.createEvent('system:info', 'experiment-loop', {
        runId,
        iteration,
        score: metrics.score,
        improved: result.improved,
        delta: result.delta.score,
      })
    );

    return success(result);
  }

  /**
   * Complete the experiment (the 'decide' phase)
   */
  completeRun(runId: string, status: 'passed' | 'failed' | 'discarded'): Result<ExperimentRun> {
    const run = this.runs.get(runId);
    if (!run) return failure(new Error(`Experiment run not found: ${runId}`));

    run.status = status;
    run.completedAt = new Date().toISOString();
    run.duration = new Date(run.completedAt).getTime() - new Date(run.startedAt).getTime();

    return success(run);
  }

  /**
   * Execute a full experiment cycle: think → modify → evaluate → decide
   *
   * This is the core autonomous loop pattern.
   */
  async runCycle(params: {
    tag: string;
    description: string;
    hypothesis: string;
    baseline: ExperimentMetrics;
    modifications: Array<Omit<Modification, 'timestamp'>>;
    evaluateFn: () => Promise<ExperimentMetrics>;
    maxIterations?: number;
  }): Promise<Result<ExperimentRun>> {
    const maxIter = params.maxIterations || 5;
    const run = await this.startRun({
      tag: params.tag,
      description: params.description,
      hypothesis: params.hypothesis,
      baseline: params.baseline,
    });

    for (const mod of params.modifications) {
      this.recordModification(run.id, mod);
    }

    let bestScore = params.baseline.score;

    for (let i = 0; i < maxIter; i++) {
      try {
        const metrics = await params.evaluateFn();
        const result = this.recordResult(run.id, i + 1, metrics);

        if (result.success && result.value.improved) {
          bestScore = metrics.score;
        }

        // If we improved significantly, accept
        if (result.success && result.value.delta.score > 0.1) {
          break;
        }
      } catch (err: unknown) {
        const errorMsg = err instanceof Error ? err.message : String(err);
        globalEventBus.emit(
          EventBus.createEvent('system:error', 'experiment-loop', {
            runId: run.id,
            iteration: i + 1,
            error: errorMsg,
          })
        );
        break;
      }
    }

    const finalStatus = bestScore > params.baseline.score ? 'passed' : 'failed';
    this.completeRun(run.id, finalStatus);

    // Prune old runs if needed
    if (this.runs.size > this.maxRuns) {
      const sorted = Array.from(this.runs.values())
        .sort((a, b) => new Date(a.startedAt).getTime() - new Date(b.startedAt).getTime());
      const toRemove = sorted.slice(0, this.runs.size - this.maxRuns);
      for (const r of toRemove) this.runs.delete(r.id);
    }

    return success(run);
  }

  getRun(runId: string): ExperimentRun | undefined {
    return this.runs.get(runId);
  }

  listRuns(): ExperimentRun[] {
    return Array.from(this.runs.values());
  }

  getBestRun(): ExperimentRun | undefined {
    return Array.from(this.runs.values())
      .filter((r) => r.status === 'passed')
      .sort((a, b) => {
        const bestA = Math.max(...a.results.map((r) => r.metrics.score), 0);
        const bestB = Math.max(...b.results.map((r) => r.metrics.score), 0);
        return bestB - bestA;
      })[0];
  }

  private computeDelta(baseline: ExperimentMetrics, current: ExperimentMetrics): ExperimentMetrics {
    return {
      score: current.score - baseline.score,
      accuracy: current.accuracy !== undefined && baseline.accuracy !== undefined
        ? current.accuracy - baseline.accuracy : undefined,
      latency: current.latency !== undefined && baseline.latency !== undefined
        ? current.latency - baseline.latency : undefined,
      errorRate: current.errorRate !== undefined && baseline.errorRate !== undefined
        ? current.errorRate - baseline.errorRate : undefined,
    };
  }
}

// =============================================================================
// Factory
// =============================================================================

export function createExperimentLoop(maxRuns?: number): ExperimentLoop {
  return new ExperimentLoop(maxRuns);
}
