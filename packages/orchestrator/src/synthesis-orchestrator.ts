/**
 * SynthesisOrchestrator — Chained ResultAggregator → FactChecker → QualityScorer → OutputAssembler Pipeline
 *
 * After 300+ parallel agents complete their sub-tasks via FanOutDispatcher
 * or BatchExecutor, the SynthesisOrchestrator orchestrates the full synthesis
 * pipeline in one call:
 *
 * 1. **Aggregate** (via ResultAggregator):
 *    - Deduplicate exact and near-duplicate results
 *    - Merge related outputs using configurable strategy
 *    - Track provenance (which task contributed to which field)
 *
 * 2. **Fact-Check** (via FactChecker):
 *    - Extract factual claims from aggregated individual results
 *    - Cross-reference claims across all outputs
 *    - Detect and resolve contradictions
 *    - Produce verification score
 *
 * 3. **Quality Score** (via QualityScorer):
 *    - Evaluate each individual result on 5 quality axes
 *    - Aggregate scores into overall quality metric
 *    - Produce improvement suggestions
 *
 * 4. **Assemble Output** (via OutputAssembler):
 *    - Convert final result into markdown/HTML/JSON/text
 *    - Include metadata (scores, provenance, timing)
 *    - Produce ready-to-save document
 */

import {
  EventBus,
  globalEventBus,
} from '@optimus/core';
import { ResultAggregator, type AggregationStrategy, type AggregatedResult, type AggregationSummary } from './result-aggregator.js';
import { FactChecker, type FactCheckReport } from './fact-checker.js';
import { QualityScorer, type QualityReport } from './quality-scorer.js';
import { OutputAssembler, type AssembledDocument, type OutputFormat } from './output-assembler.js';
import type { FanOutResult } from './fan-out-dispatcher.js';

// =============================================================================
// Types
// =============================================================================

export interface SynthesisConfig {
  /** Default merge strategy for aggregation */
  aggregationStrategy?: AggregationStrategy;
  /** Enable quality scoring after fact-checking */
  enableQualityScoring: boolean;
  /** Enable output assembly after quality scoring */
  enableOutputAssembly: boolean;
  /** Default output format for assembly */
  outputFormat: OutputFormat;
  /** Minimum quality score to pass (1-5) */
  minQualityScore: number;
  /** Whether to warn (not fail) on low quality */
  lenientQualityGate: boolean;
  /** Emit progress events */
  emitEvents: boolean;
}

export interface SynthesisOptions {
  /** Override merge strategy for this run */
  strategy?: AggregationStrategy;
  /** Task type hint for type-specific strategies */
  type?: string;
  /** Additional context for the pipeline */
  context?: Record<string, unknown>;
  /** Output format override */
  outputFormat?: OutputFormat;
}

export interface SynthesisResult {
  /** Deduplicated, merged output from ResultAggregator */
  aggregatedOutput: Record<string, unknown>;
  /** Aggregation summary with duplicate counts, strategy, timing */
  aggregationSummary: AggregationSummary;
  /** Fact-check report with claims, contradictions, verification score */
  factCheckReport?: FactCheckReport;
  /** Quality report with 5-axis scores */
  qualityReport?: QualityReport;
  /** Assembled document in the requested format */
  assembledDocument?: AssembledDocument;
  /** Rendered output string (markdown/HTML/etc.) */
  renderedOutput?: string;
  /** Individual results preserved (if ResultAggregator configured to keep them) */
  individualResults?: FanOutResult[];
  /** Provenance tracking — which tasks contributed to output fields */
  provenance?: Record<string, string[]>;
  /** Total processing time for the full pipeline in ms */
  processingTimeMs: number;
  /** Number of raw inputs received */
  totalInputs: number;
  /** Number of duplicates removed during aggregation */
  duplicatesRemoved: number;
  /** Overall verification score from FactChecker (0-1, or 0 if no claims) */
  verificationScore: number;
  /** Overall quality score from QualityScorer (0-5, or 0 if not evaluated) */
  qualityScore: number;
  /** Whether the output passed the quality gate */
  qualityGatePassed: boolean;
}

// =============================================================================
// Default Config
// =============================================================================

const DEFAULT_CONFIG: SynthesisConfig = {
  aggregationStrategy: undefined,
  enableQualityScoring: true,
  enableOutputAssembly: true,
  outputFormat: 'markdown',
  minQualityScore: 3.0,
  lenientQualityGate: true,
  emitEvents: true,
};

// =============================================================================
// SynthesisOrchestrator
// =============================================================================

export class SynthesisOrchestrator {
  private config: SynthesisConfig;
  private resultAggregator: ResultAggregator;
  private factChecker: FactChecker;
  private qualityScorer?: QualityScorer;
  private outputAssembler?: OutputAssembler;

  constructor(
    resultAggregator: ResultAggregator,
    factChecker: FactChecker,
    qualityScorer?: QualityScorer,
    outputAssembler?: OutputAssembler,
    config?: Partial<SynthesisConfig>
  ) {
    this.resultAggregator = resultAggregator;
    this.factChecker = factChecker;
    this.qualityScorer = qualityScorer;
    this.outputAssembler = outputAssembler;
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /**
   * Run the full synthesis pipeline on a set of raw agent outputs.
   *
   * Pipeline:
   * 1. Aggregate (dedup + merge) via ResultAggregator
   * 2. Fact-check (claim extraction + contradiction detection) via FactChecker
   * 3. Quality score (5-axis evaluation) via QualityScorer
   * 4. Assemble output (markdown/HTML/JSON/text) via OutputAssembler
   * 5. Combine into a single SynthesisResult with all metadata
   *
   * If no valid outputs are provided, returns an empty result.
   */
  async orchestrate(
    rawResults: FanOutResult[],
    options?: SynthesisOptions
  ): Promise<SynthesisResult> {
    const startTime = Date.now();
    const totalInputs = rawResults.length;

    await this.emitEvent('synthesis:started', {
      totalInputs,
      strategy: options?.strategy || this.config.aggregationStrategy,
      type: options?.type,
    });

    // Phase 1: Aggregate via ResultAggregator
    const aggregated = await this.resultAggregator.aggregate(rawResults, {
      strategy: options?.strategy || this.config.aggregationStrategy,
      type: options?.type,
      context: options?.context,
    });

    await this.emitEvent('synthesis:aggregated', {
      duplicatesRemoved: aggregated.summary.duplicatesRemoved,
      uniqueCount: aggregated.summary.uniqueCount,
      strategyUsed: aggregated.summary.strategyUsed,
      aggregationTimeMs: aggregated.summary.processingTimeMs,
    });

    // Phase 2: Fact-check via FactChecker
    let factCheckReport: FactCheckReport | undefined;
    if (aggregated.individualResults && aggregated.individualResults.length > 0) {
      factCheckReport = await this.factChecker.check(aggregated.individualResults);

      await this.emitEvent('synthesis:fact-checked', {
        totalClaims: factCheckReport.summary.totalClaims,
        contradictionsFound: factCheckReport.summary.contradictionsFound,
        contradictionsResolved: factCheckReport.summary.contradictionsResolved,
        verificationScore: factCheckReport.verificationScore,
        factCheckTimeMs: factCheckReport.summary.processingTimeMs,
      });
    }

    // Phase 3: Quality score via QualityScorer (Phase 3.5)
    let qualityReport: QualityReport | undefined;
    let qualityGatePassed = true;
    if (this.config.enableQualityScoring && this.qualityScorer && aggregated.individualResults && aggregated.individualResults.length > 0) {
      qualityReport = await this.qualityScorer.evaluate(
        aggregated.individualResults,
        { taskContext: options?.context?.goal as string | undefined }
      );

      qualityGatePassed = qualityReport.overallScore >= this.config.minQualityScore ||
        this.config.lenientQualityGate;

      await this.emitEvent('synthesis:quality-scored', {
        overallScore: qualityReport.overallScore,
        resultsEvaluated: qualityReport.resultsEvaluated,
        verdict: qualityReport.verdict.type,
        qualityGatePassed,
        qualityTimeMs: qualityReport.processingTimeMs,
      });
    }

    // Phase 4: Assemble output via OutputAssembler (Phase 3.5)
    let assembledDocument: AssembledDocument | undefined;
    let renderedOutput: string | undefined;
    const hasValidOutputs = aggregated.individualResults && aggregated.individualResults.length > 0;
    if (this.config.enableOutputAssembly && this.outputAssembler && hasValidOutputs) {
      const format = options?.outputFormat || this.config.outputFormat;
      assembledDocument = this.outputAssembler.assemble(
        aggregated.output,
        {
          title: typeof options?.context?.goal === 'string'
            ? options.context.goal.slice(0, 80)
            : 'Synthesis Report',
          outputCount: aggregated.summary.totalInputs,
          duplicatesRemoved: aggregated.summary.duplicatesRemoved,
          strategy: aggregated.summary.strategyUsed,
          qualityScore: qualityReport?.overallScore,
          verificationScore: factCheckReport?.verificationScore,
          contradictionsFound: factCheckReport?.summary.contradictionsFound,
          contradictionsResolved: factCheckReport?.summary.contradictionsResolved,
          processingTimeMs: aggregated.summary.processingTimeMs,
        }
      );
      renderedOutput = this.outputAssembler.render(assembledDocument, format);

      await this.emitEvent('synthesis:assembled', {
        format,
        sections: assembledDocument.sections.length,
        renderedLength: renderedOutput.length,
      });
    }

    const processingTimeMs = Date.now() - startTime;

    await this.emitEvent('synthesis:completed', {
      totalInputs,
      duplicatesRemoved: aggregated.summary.duplicatesRemoved,
      uniqueCount: aggregated.summary.uniqueCount,
      verificationScore: factCheckReport?.verificationScore ?? 0,
      qualityScore: qualityReport?.overallScore ?? 0,
      qualityGatePassed,
      hasAssembledOutput: !!renderedOutput,
      processingTimeMs,
    });

    return {
      aggregatedOutput: aggregated.output,
      aggregationSummary: aggregated.summary,
      factCheckReport,
      qualityReport,
      assembledDocument,
      renderedOutput,
      individualResults: aggregated.individualResults,
      provenance: aggregated.provenance,
      processingTimeMs,
      totalInputs,
      duplicatesRemoved: aggregated.summary.duplicatesRemoved,
      verificationScore: factCheckReport?.verificationScore ?? 0,
      qualityScore: qualityReport?.overallScore ?? 0,
      qualityGatePassed,
    };
  }

  /**
   * Convenience: orchestrate from a Map<string, FanOutResult>
   */
  async orchestrateFromMap(
    resultsMap: Map<string, FanOutResult>,
    options?: SynthesisOptions
  ): Promise<SynthesisResult> {
    return this.orchestrate(Array.from(resultsMap.values()), options);
  }

  /**
   * Update configuration at runtime
   */
  updateConfig(update: Partial<SynthesisConfig>): void {
    this.config = { ...this.config, ...update };
  }

  /**
   * Get current configuration
   */
  getConfig(): SynthesisConfig {
    return { ...this.config };
  }

  /**
   * Get the underlying ResultAggregator instance
   */
  getResultAggregator(): ResultAggregator {
    return this.resultAggregator;
  }

  /**
   * Get the underlying FactChecker instance
   */
  getFactChecker(): FactChecker {
    return this.factChecker;
  }

  /**
   * Get the underlying QualityScorer instance
   */
  getQualityScorer(): QualityScorer | undefined {
    return this.qualityScorer;
  }

  /**
   * Get the underlying OutputAssembler instance
   */
  getOutputAssembler(): OutputAssembler | undefined {
    return this.outputAssembler;
  }

  // =========================================================================
  // Private: Events
  // =========================================================================

  private async emitEvent(type: string, data: Record<string, unknown>): Promise<void> {
    if (!this.config.emitEvents) return;
    try {
      await globalEventBus.emit(
        EventBus.createEvent(type as any, 'synthesis-orchestrator', data)
      );
    } catch {
      // Best-effort
    }
  }
}

// =============================================================================
// Factory
// =============================================================================

export function createSynthesisOrchestrator(
  resultAggregator: ResultAggregator,
  factChecker: FactChecker,
  config?: Partial<SynthesisConfig>,
  qualityScorer?: QualityScorer,
  outputAssembler?: OutputAssembler
): SynthesisOrchestrator {
  return new SynthesisOrchestrator(
    resultAggregator,
    factChecker,
    qualityScorer,
    outputAssembler,
    config
  );
}
