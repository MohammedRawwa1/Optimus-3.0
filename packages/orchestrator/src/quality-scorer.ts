/**
 * QualityScorer — 5-Axis Quality Evaluation for Agent Outputs (Phase 3.5)
 *
 * After the ResultAggregator and FactChecker produce their outputs, the
 * QualityScorer evaluates the quality of each individual agent result
 * and the overall aggregated output across 5 quality axes:
 *
 * 1. **Accuracy** — Factual correctness, citation of sources, verification signals
 * 2. **Completeness** — Coverage of edge cases, error handling, verification steps
 * 3. **Clarity** — Structure, readability, use of headings/code blocks, paragraph length
 * 4. **Actionability** — Specific commands, next steps, concrete deliverables
 * 5. **Conciseness** — Signal-to-noise ratio, redundancy, meta-commentary
 *
 * Each axis yields a score from 1–5 (5 = excellent) with supporting evidence
 * and improvement suggestions. The orchestrator uses these scores to produce
 * a final quality-gated output.
 *
 * Adapted from:
 * - ECC-main agent-self-evaluation (5-axis rubric)
 * - UPGRADE-PLAN-2026.md Section 4.4 — Quality Scorer template
 */

import {
  EventBus,
  globalEventBus,
} from '@optimus/core';
import type { FanOutResult } from './fan-out-dispatcher.js';
import { AgentEvaluator, createAgentEvaluator, type EvaluationReport, type AxisScore } from './agent-evaluator.js';

// =============================================================================
// Types
// =============================================================================

export interface QualityScorerConfig {
  /** Minimum overall score to pass quality gate (1-5) */
  minPassingScore: number;
  /** Whether to emit events */
  emitEvents: boolean;
  /** Task description context for conciseness evaluation */
  taskContext?: string;
}

export interface QualityReport {
  /** Overall quality score (1-5, weighted average) */
  overallScore: number;
  /** Per-axis breakdown */
  axes: AxisScore[];
  /** Number of results evaluated */
  resultsEvaluated: number;
  /** Verdict */
  verdict: QualityVerdict;
  /** Improvement suggestions (top 3) */
  topImprovements: string[];
  /** Critical axes (score ≤ 2) */
  criticalAxes: string[];
  /** Individual evaluation reports per result */
  individualReports: EvaluationReport[];
  /** Processing time in ms */
  processingTimeMs: number;
}

export type QualityVerdict =
  | { type: 'deliver'; message: string }
  | { type: 'fix'; message: string; fixAxes: string[] }
  | { type: 'redo'; message: string; weakestAxis: string };

export interface ScoredOutput {
  /** The output content/text */
  content: string;
  /** Source task ID */
  taskId: string;
  /** Quality report if evaluated */
  report?: EvaluationReport;
}

// =============================================================================
// Default Config
// =============================================================================

const DEFAULT_CONFIG: QualityScorerConfig = {
  minPassingScore: 3.5,
  emitEvents: true,
  taskContext: undefined,
};

// =============================================================================
// QualityScorer
// =============================================================================

export class QualityScorer {
  private config: QualityScorerConfig;
  private evaluator: AgentEvaluator;

  constructor(config?: Partial<QualityScorerConfig>) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.evaluator = createAgentEvaluator({
      minPassingScore: Math.floor(this.config.minPassingScore),
      emitEvents: false, // We handle events ourselves
    });
  }

  /**
   * Score a single output against the 5-axis rubric.
   * Returns an individual EvaluationReport.
   */
  scoreOutput(task: string, content: string): EvaluationReport {
    return this.evaluator.evaluate(task, content);
  }

  /**
   * Evaluate a set of agent outputs and produce a consolidated QualityReport.
   *
   * Pipeline:
   * 1. Evaluate each individual output using the 5-axis rubric
   * 2. Aggregate individual scores into an overall quality score
   * 3. Determine verdict (deliver / fix / redo)
   * 4. Extract top improvement suggestions
   */
  async evaluate(
    outputs: FanOutResult[],
    options?: { taskContext?: string }
  ): Promise<QualityReport> {
    const startTime = Date.now();

    await this.emitEvent('quality:started', {
      totalOutputs: outputs.length,
    });

    // Filter to completed outputs with content
    const validOutputs = outputs.filter(
      o => o.status === 'completed' && o.output !== null
    );

    if (validOutputs.length === 0) {
      const empty: QualityReport = {
        overallScore: 0,
        axes: [],
        resultsEvaluated: 0,
        verdict: { type: 'redo', message: 'No valid outputs to evaluate', weakestAxis: 'accuracy' },
        topImprovements: ['No outputs available for evaluation'],
        criticalAxes: [],
        individualReports: [],
        processingTimeMs: Date.now() - startTime,
      };
      return empty;
    }

    const taskContext = options?.taskContext || this.config.taskContext || '';

    // Phase 1: Evaluate each individual output
    const individualReports: EvaluationReport[] = [];
    for (const output of validOutputs) {
      const text = this.getTextFromOutput(output);
      if (!text) continue;

      const report = this.evaluator.evaluate(
        output.taskId + (taskContext ? ': ' + taskContext : ''),
        text
      );
      individualReports.push(report);
    }

    await this.emitEvent('quality:evaluated', {
      individualCount: individualReports.length,
    });

    // Phase 2: Aggregate scores into overall quality score
    const axes = this.aggregateAxes(individualReports);
    const overallScore = axes.length > 0
      ? Math.round(axes.reduce((s, a) => s + a.score, 0) / axes.length * 100) / 100
      : 0;

    // Phase 3: Determine verdict
    const verdict = this.determineVerdict(axes, overallScore);

    // Phase 4: Extract top improvements
    const topImprovements = this.extractTopImprovements(individualReports);

    const criticalAxes = axes.filter(a => a.score <= 2).map(a => a.name);

    const processingTimeMs = Date.now() - startTime;

    await this.emitEvent('quality:completed', {
      overallScore,
      resultsEvaluated: validOutputs.length,
      verdict: verdict.type,
      criticalAxes: criticalAxes.length,
      processingTimeMs,
    });

    return {
      overallScore,
      axes,
      resultsEvaluated: validOutputs.length,
      verdict,
      topImprovements,
      criticalAxes,
      individualReports,
      processingTimeMs,
    };
  }

  /**
   * Convenience: evaluate from a Map<string, FanOutResult>
   */
  async evaluateFromMap(
    resultsMap: Map<string, FanOutResult>,
    options?: { taskContext?: string }
  ): Promise<QualityReport> {
    return this.evaluate(Array.from(resultsMap.values()), options);
  }

  /**
   * Quick gate check: does the output pass the minimum quality threshold?
   */
  passesGate(
    outputs: FanOutResult[] | string,
    taskContext?: string
  ): boolean {
    if (typeof outputs === 'string') {
      const report = this.evaluator.evaluate(taskContext || '', outputs);
      return report.overall >= this.config.minPassingScore && report.verdict.type !== 'redo';
    }
    // Async but we need sync — quick check using first output
    const first = outputs.find(o => o.status === 'completed' && o.output);
    if (!first) return false;
    const text = this.getTextFromOutput(first);
    const report = this.evaluator.evaluate(taskContext || first.taskId, text);
    return report.overall >= this.config.minPassingScore && report.verdict.type !== 'redo';
  }

  /**
   * Update configuration at runtime
   */
  updateConfig(update: Partial<QualityScorerConfig>): void {
    this.config = { ...this.config, ...update };
    this.evaluator = createAgentEvaluator({
      minPassingScore: Math.floor(this.config.minPassingScore),
      emitEvents: false,
    });
  }

  /**
   * Get current configuration
   */
  getConfig(): QualityScorerConfig {
    return { ...this.config };
  }

  // =========================================================================
  // Private: Score Aggregation
  // =========================================================================

  /**
   * Aggregate per-axis scores across all individual evaluation reports.
   * Each axis score is the average across all reports, with evidence merged.
   */
  private aggregateAxes(reports: EvaluationReport[]): AxisScore[] {
    if (reports.length === 0) return [];

    const axisMap = new Map<string, { scores: number[]; evidence: string[]; improvements: string[]; label: string }>();

    for (const report of reports) {
      for (const axis of report.axes) {
        const existing = axisMap.get(axis.name);
        if (existing) {
          existing.scores.push(axis.score);
          existing.evidence.push(...axis.evidence);
          if (axis.improvement) existing.improvements.push(axis.improvement);
        } else {
          axisMap.set(axis.name, {
            scores: [axis.score],
            evidence: [...axis.evidence],
            improvements: axis.improvement ? [axis.improvement] : [],
            label: axis.label,
          });
        }
      }
    }

    const axes: AxisScore[] = [];
    for (const [name, data] of axisMap) {
      const avgScore = Math.round(
        data.scores.reduce((s, v) => s + v, 0) / data.scores.length * 10
      ) / 10;

      // Deduplicate evidence
      const uniqueEvidence = [...new Set(data.evidence)];
      // Keep most common improvement suggestion
      const improvement = data.improvements.length > 0
        ? data.improvements.sort((a, b) =>
            data.improvements.filter(x => x === a).length -
            data.improvements.filter(x => x === b).length
          ).pop()
        : undefined;

      axes.push({
        name: name as any,
        label: data.label,
        score: avgScore,
        evidence: uniqueEvidence.slice(0, 5), // Top 5
        improvement,
      });
    }

    return axes;
  }

  /**
   * Determine the quality verdict based on axis scores and overall score.
   */
  private determineVerdict(
    axes: AxisScore[],
    overallScore: number
  ): QualityVerdict {
    const worstAxis = axes.reduce((a, b) => a.score < b.score ? a : b);
    const criticalAxes = axes.filter(a => a.score <= 2).map(a => a.name);
    const fixAxes = axes.filter(a => a.score < this.config.minPassingScore && a.score > 2).map(a => a.name);

    if (criticalAxes.length > 0) {
      return {
        type: 'redo',
        message: `Redo with specific fixes. Weakest axis: ${worstAxis.label} (${worstAxis.score}/5). Critical axes: ${criticalAxes.join(', ')}`,
        weakestAxis: worstAxis.name,
      };
    }

    if (fixAxes.length > 0) {
      return {
        type: 'fix',
        message: `Fix ${fixAxes.join('/')} issues (score below ${this.config.minPassingScore}/5), then deliver.`,
        fixAxes,
      };
    }

    if (overallScore >= 4.5) {
      return { type: 'deliver', message: 'Excellent quality. Deliver as-is.' };
    }

    return { type: 'deliver', message: 'Acceptable quality. Minor improvements noted.' };
  }

  /**
   * Extract top improvement suggestions across all individual reports.
   */
  private extractTopImprovements(reports: EvaluationReport[]): string[] {
    const improvements: string[] = [];

    for (const report of reports) {
      improvements.push(...report.topImprovements);
    }

    // Deduplicate and sort by frequency
    const freq = new Map<string, number>();
    for (const imp of improvements) {
      freq.set(imp, (freq.get(imp) || 0) + 1);
    }

    return [...new Set(improvements)]
      .sort((a, b) => (freq.get(b) || 0) - (freq.get(a) || 0))
      .slice(0, 3);
  }

  // =========================================================================
  // Private: Utilities
  // =========================================================================

  /**
   * Extract text content from an agent output
   */
  private getTextFromOutput(output: FanOutResult): string {
    if (!output.output) return '';
    if (typeof output.output.content === 'string') return output.output.content;
    if (typeof output.output.text === 'string') return output.output.text;

    const textParts: string[] = [];
    for (const value of Object.values(output.output)) {
      if (typeof value === 'string') textParts.push(value);
    }
    if (textParts.length > 0) return textParts.join('\n');

    return JSON.stringify(output.output);
  }

  private async emitEvent(type: string, data: Record<string, unknown>): Promise<void> {
    if (!this.config.emitEvents) return;
    try {
      await globalEventBus.emit(
        EventBus.createEvent(type as any, 'quality-scorer', data)
      );
    } catch {
      // Best-effort
    }
  }
}

// =============================================================================
// Factory
// =============================================================================

export function createQualityScorer(config?: Partial<QualityScorerConfig>): QualityScorer {
  return new QualityScorer(config);
}
