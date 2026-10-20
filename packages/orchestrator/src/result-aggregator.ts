/**
 * ResultAggregator — Synthesis and Deduplication Layer (MIMO 3.0 Phase 3)
 *
 * After 300+ parallel agents complete their sub-tasks, the ResultAggregator
 * takes the raw outputs and produces a coherent, deduplicated, merged result:
 *
 * 1. **Deduplication** — Detects and removes duplicate/redundant outputs using
 *    content hash comparison, Jaccard similarity, and configurable thresholds
 * 2. **Merge** — Combines related results into unified structures (type-aware:
 *    arrays are concatenated, objects are deep-merged, text is synthesized)
 * 3. **Synthesis** — Produces a structured final output with summary metadata
 *
 * This is the synthesis layer of the MetaPlanner pipeline, invoked after
 * Phase 2 fan-out/batch execution completes. It transforms the raw Map<string, FanOutResult>
 * into a polished, production-ready result.
 *
 * Adapted from:
 * - UPGRADE-PLAN-2026.md Section 4.3 — Result Aggregator template
 * - Existing pattern-extractor deduplication logic
 * - Observability dashboard aggregation patterns
 */

import {
  EventBus,
  globalEventBus,
  type Result,
  success,
  failure,
} from '@optimus/core';
import type { FanOutResult } from './fan-out-dispatcher.js';

// =============================================================================
// Types
// =============================================================================

export type AggregationStrategy = 'concatenate' | 'deep-merge' | 'vote' | 'priority' | 'latest';

export interface AggregatorConfig {
  /** Similarity threshold (0-1) for deduplication. 0.8 = 80% similarity = duplicate */
  similarityThreshold: number;
  /** Strategy for merging results of the same type */
  defaultMergeStrategy: AggregationStrategy;
  /** Type-specific merge strategy overrides */
  typeStrategies: Record<string, AggregationStrategy>;
  /** Whether to use Jaccard similarity (more accurate) or hash-based (faster) */
  useJaccardSimilarity: boolean;
  /** Max tokens for the final synthesized output */
  maxOutputTokens: number;
  /** Whether to preserve all individual results in metadata */
  preserveIndividualResults: boolean;
  /** Whether to track merge provenance (which source tasks contributed) */
  trackProvenance: boolean;
  /** Emit events during aggregation */
  emitEvents: boolean;
}

export interface AggregatedResult {
  /** The synthesized, deduplicated, merged output */
  output: Record<string, unknown>;
  /** Summary of the aggregation process */
  summary: AggregationSummary;
  /** All individual results preserved (if config.preserveIndividualResults) */
  individualResults?: FanOutResult[];
  /** Provenance tracking — which tasks contributed to which output fields */
  provenance?: Record<string, string[]>;
}

export interface AggregationSummary {
  /** Total inputs received */
  totalInputs: number;
  /** Number of duplicates detected and removed */
  duplicatesRemoved: number;
  /** Number of unique results after deduplication */
  uniqueCount: number;
  /** Number of merge operations performed */
  mergeCount: number;
  /** Total processing time in ms */
  processingTimeMs: number;
  /** Size of the output object (number of top-level keys) */
  outputFieldCount: number;
  /** Aggregation strategy used */
  strategyUsed: AggregationStrategy;
}

export interface MergeProvenance {
  /** The output field path */
  field: string;
  /** IDs of tasks that contributed to this field */
  sourceTaskIds: string[];
  /** How many sources contributed */
  sourceCount: number;
}

// =============================================================================
// Default Config
// =============================================================================

const DEFAULT_CONFIG: AggregatorConfig = {
  similarityThreshold: 0.75,
  defaultMergeStrategy: 'concatenate',
  typeStrategies: {
    research: 'deep-merge',
    analysis: 'vote',
    code: 'latest',
    review: 'vote',
    data: 'concatenate',
    write: 'deep-merge',
    test: 'deep-merge',
  },
  useJaccardSimilarity: true,
  maxOutputTokens: 16384,
  preserveIndividualResults: true,
  trackProvenance: true,
  emitEvents: true,
};

// =============================================================================
// ResultAggregator
// =============================================================================

export class ResultAggregator {
  private config: AggregatorConfig;

  constructor(config?: Partial<AggregatorConfig>) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /**
   * Aggregate an array of raw outputs (from FanOutDispatcher or similar).
   * Returns a deduplicated, merged, synthesized result.
   */
  async aggregate(
    outputs: FanOutResult[],
    options?: {
      strategy?: AggregationStrategy;
      type?: string;
      context?: Record<string, unknown>;
    }
  ): Promise<AggregatedResult> {
    const startTime = Date.now();

    await this.emitEvent('aggregator:started', {
      totalInputs: outputs.length,
      strategy: options?.strategy || this.config.defaultMergeStrategy,
    });

    // Filter out failed/skipped/aborted results
    const validOutputs = outputs.filter(
      o => o.status === 'completed' && o.output !== null
    );

    if (validOutputs.length === 0) {
      return {
        output: { message: 'No valid outputs to aggregate', empty: true },
        summary: {
          totalInputs: outputs.length,
          duplicatesRemoved: 0,
          uniqueCount: 0,
          mergeCount: 0,
          processingTimeMs: Date.now() - startTime,
          outputFieldCount: 2,
          strategyUsed: options?.strategy || this.config.defaultMergeStrategy,
        },
        individualResults: this.config.preserveIndividualResults ? [...validOutputs] : undefined,
      };
    }

    // Phase 1: Deduplicate
    const unique = this.deduplicate(validOutputs);
    const duplicatesRemoved = validOutputs.length - unique.length;

    await this.emitEvent('aggregator:deduplicated', {
      before: validOutputs.length,
      after: unique.length,
      removed: duplicatesRemoved,
    });

    // Phase 2: Determine merge strategy
    const strategy = options?.strategy ||
      (options?.type ? this.config.typeStrategies[options.type] : undefined) ||
      this.config.defaultMergeStrategy;

    // Phase 3: Merge according to strategy
    const merged = this.mergeByStrategy(unique, strategy, options?.type);

    // Phase 4: Build provenance
    const provenance: Record<string, string[]> = {};
    if (this.config.trackProvenance) {
      for (const result of unique) {
        for (const key of Object.keys(result.output || {})) {
          if (!provenance[key]) provenance[key] = [];
          provenance[key].push(result.taskId);
        }
      }
    }

    const processingTimeMs = Date.now() - startTime;

    await this.emitEvent('aggregator:completed', {
      uniqueCount: unique.length,
      duplicatesRemoved,
      mergeCount: Object.keys(merged).length,
      processingTimeMs,
      strategyUsed: strategy,
    });

    return {
      output: merged,
      summary: {
        totalInputs: outputs.length,
        duplicatesRemoved,
        uniqueCount: unique.length,
        mergeCount: Object.keys(merged).length,
        processingTimeMs,
        outputFieldCount: Object.keys(merged).length,
        strategyUsed: strategy,
      },
      individualResults: this.config.preserveIndividualResults ? unique : undefined,
      provenance: this.config.trackProvenance ? provenance : undefined,
    };
  }

  /**
   * Convenience: aggregate from a Map<string, FanOutResult> (output of FanOutDispatcher.dispatchAll)
   */
  async aggregateFromMap(
    resultsMap: Map<string, FanOutResult>,
    options?: {
      strategy?: AggregationStrategy;
      type?: string;
      context?: Record<string, unknown>;
    }
  ): Promise<AggregatedResult> {
    return this.aggregate(Array.from(resultsMap.values()), options);
  }

  /**
   * Update configuration at runtime
   */
  updateConfig(update: Partial<AggregatorConfig>): void {
    this.config = { ...this.config, ...update };
  }

  /**
   * Get current configuration
   */
  getConfig(): AggregatorConfig {
    return { ...this.config };
  }

  // =========================================================================
  // Private: Deduplication
  // =========================================================================

  /**
   * Deduplicate outputs using configurable similarity detection.
   *
   * Phase 1: Fast hash-based dedup (exact duplicates)
   * Phase 2: Jaccard similarity for near-duplicates
   *
   * Returns unique outputs in order (first occurrence wins).
   */
  private deduplicate(outputs: FanOutResult[]): FanOutResult[] {
    const unique: FanOutResult[] = [];
    const hashes = new Set<string>();

    for (const output of outputs) {
      const content = JSON.stringify(output.output);
      const hash = this.contentHash(content);

      // Phase 1: Exact dedup via hash
      if (hashes.has(hash)) continue;
      hashes.add(hash);

      // Phase 2: Near-duplicate detection via Jaccard similarity
      if (this.config.useJaccardSimilarity) {
        let isDuplicate = false;
        for (const existing of unique) {
          const existingContent = JSON.stringify(existing.output);
          const similarity = this.jaccardSimilarity(content, existingContent);
          if (similarity >= this.config.similarityThreshold) {
            isDuplicate = true;
            break;
          }
        }
        if (isDuplicate) continue;
      }

      unique.push(output);
    }

    return unique;
  }

  /**
   * Simple content hash for exact deduplication
   */
  private contentHash(content: string): string {
    let hash = 0;
    for (let i = 0; i < content.length; i++) {
      const char = content.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash; // Convert to 32-bit integer
    }
    return `hash-${hash}`;
  }

  /**
   * Jaccard similarity between two strings (token-based).
   * score = |intersection| / |union|
   */
  private jaccardSimilarity(a: string, b: string): number {
    const tokensA = this.tokenize(a);
    const tokensB = this.tokenize(b);

    if (tokensA.size === 0 && tokensB.size === 0) return 1;
    if (tokensA.size === 0 || tokensB.size === 0) return 0;

    let intersection = 0;
    for (const token of tokensA) {
      if (tokensB.has(token)) intersection++;
    }

    const union = tokensA.size + tokensB.size - intersection;
    return union > 0 ? intersection / union : 0;
  }

  /**
   * Split text into word tokens (lowercase, no punctuation)
   */
  private tokenize(text: string): Set<string> {
    const words = text.toLowerCase()
      .replace(/[^\w\s]/g, ' ')
      .split(/\s+/)
      .filter(w => w.length > 2); // Skip short words (articles, prepositions)
    return new Set(words);
  }

  // =========================================================================
  // Private: Merging
  // =========================================================================

  /**
   * Merge results according to the selected strategy.
   */
  private mergeByStrategy(
    results: FanOutResult[],
    strategy: AggregationStrategy,
    type?: string
  ): Record<string, unknown> {
    const outputs = results.map(r => r.output || {});

    switch (strategy) {
      case 'concatenate':
        return this.mergeConcatenate(outputs);
      case 'deep-merge':
        return this.mergeDeep(outputs);
      case 'vote':
        return this.mergeVote(outputs);
      case 'priority':
        return this.mergePriority(outputs);
      case 'latest':
        return this.mergeLatest(results);
      default:
        return this.mergeConcatenate(outputs);
    }
  }

  /**
   * Concatenation merge — combines arrays and appends objects under
   * a "results" key. Simple and lossless.
   */
  private mergeConcatenate(outputs: Record<string, unknown>[]): Record<string, unknown> {
    const merged: Record<string, unknown> = {
      _merged: true,
      _mergeStrategy: 'concatenate',
      _sourceCount: outputs.length,
    };

    // Collect all keys
    const allKeys = new Set<string>();
    for (const output of outputs) {
      for (const key of Object.keys(output)) {
        allKeys.add(key);
      }
    }

    for (const key of allKeys) {
      const values = outputs
        .map(o => o[key])
        .filter(v => v !== undefined);

      if (values.length === 0) continue;

      // If all values are arrays, concatenate
      if (values.every(v => Array.isArray(v))) {
        merged[key] = ([] as unknown[]).concat(...(values as unknown[][]));
        continue;
      }

      // If all values are strings, join with newlines
      if (values.every(v => typeof v === 'string')) {
        merged[key] = (values as string[]).join('\n\n---\n\n');
        continue;
      }

      // Otherwise, collect as array
      merged[key] = values;
    }

    // Add a synthesis text field
    const textValues = outputs
      .map(o => typeof o.content === 'string' ? o.content : null)
      .filter(Boolean) as string[];
    if (textValues.length > 0) {
      merged.synthesis = textValues.join('\n\n---\n\n');
    }

    return merged;
  }

  /**
   * Deep merge — recursively merges objects, concatenates arrays,
   * and prefers the first non-undefined value for primitives.
   */
  private mergeDeep(outputs: Record<string, unknown>[]): Record<string, unknown> {
    const merged: Record<string, unknown> = {
      _merged: true,
      _mergeStrategy: 'deep-merge',
      _sourceCount: outputs.length,
    };

    const allKeys = new Set<string>();
    for (const output of outputs) {
      for (const key of Object.keys(output)) {
        allKeys.add(key);
      }
    }

    for (const key of allKeys) {
      const values = outputs
        .map(o => o[key])
        .filter(v => v !== undefined);

      if (values.length === 0) continue;

      // If all are objects (and not arrays), deep merge
      if (values.every(v => typeof v === 'object' && !Array.isArray(v) && v !== null)) {
        merged[key] = this.deepMergeObjects(values as Record<string, unknown>[]);
        continue;
      }

      // If all are arrays, deduplicate and concatenate
      if (values.every(v => Array.isArray(v))) {
        const flat = ([] as unknown[]).concat(...(values as unknown[][]));
        merged[key] = [...new Set(flat.map(v => JSON.stringify(v)))].map(v => JSON.parse(v));
        continue;
      }

      // For mixed/scalar values, use the first non-null value
      merged[key] = values[0];
    }

    return merged;
  }

  /**
   * Recursively deep-merge multiple objects
   */
  private deepMergeObjects(objects: Record<string, unknown>[]): Record<string, unknown> {
    if (objects.length === 0) return {};
    if (objects.length === 1) return { ...objects[0] };

    const result: Record<string, unknown> = {};

    for (const obj of objects) {
      for (const [key, value] of Object.entries(obj)) {
        if (value === undefined) continue;

        if (key in result) {
          const existing = result[key];
          // Both objects → recursive merge
          if (typeof existing === 'object' && typeof value === 'object' &&
              !Array.isArray(existing) && !Array.isArray(value) &&
              existing !== null && value !== null) {
            result[key] = this.deepMergeObjects([existing as Record<string, unknown>, value as Record<string, unknown>]);
          }
          // Both arrays → concatenate unique
          else if (Array.isArray(existing) && Array.isArray(value)) {
            const merged = [...existing as unknown[], ...value as unknown[]];
            result[key] = [...new Set(merged.map(v => JSON.stringify(v)))].map(v => JSON.parse(v));
          }
          // Otherwise, keep existing (first wins)
        } else {
          result[key] = value;
        }
      }
    }

    return result;
  }

  /**
   * Vote-based merge — for each key, pick the value that appears most
   * frequently across all outputs. Ties are broken by first occurrence.
   *
   * Best for: analysis, review — multiple agents evaluating the same thing.
   */
  private mergeVote(outputs: Record<string, unknown>[]): Record<string, unknown> {
    const merged: Record<string, unknown> = {
      _merged: true,
      _mergeStrategy: 'vote',
      _sourceCount: outputs.length,
    };

    const allKeys = new Set<string>();
    for (const output of outputs) {
      for (const key of Object.keys(output)) {
        allKeys.add(key);
      }
    }

    for (const key of allKeys) {
      const values = outputs
        .map(o => o[key])
        .filter(v => v !== undefined);

      if (values.length === 0) continue;

      // Count occurrences (using stringified value as key)
      const counts = new Map<string, { count: number; value: unknown; firstIndex: number }>();
      for (let i = 0; i < values.length; i++) {
        const strKey = JSON.stringify(values[i]);
        const existing = counts.get(strKey);
        if (existing) {
          existing.count++;
        } else {
          counts.set(strKey, { count: 1, value: values[i], firstIndex: i });
        }
      }

      // Pick the most common value (tie-break by first occurrence)
      let best: { count: number; value: unknown; firstIndex: number } | undefined;
      for (const entry of counts.values()) {
        if (!best || entry.count > best.count ||
            (entry.count === best.count && entry.firstIndex < best.firstIndex)) {
          best = entry;
        }
      }

      if (best) {
        merged[key] = best.value;
      }
    }

    return merged;
  }

  /**
   * Priority-based merge — for each key, use the value from the highest
   * priority source. Priority is determined by the result's order in the array
   * (first = highest priority).
   *
   * Best for: hierarchical outputs with clear primary/secondary sources.
   */
  private mergePriority(outputs: Record<string, unknown>[]): Record<string, unknown> {
    const merged: Record<string, unknown> = {
      _merged: true,
      _mergeStrategy: 'priority',
      _sourceCount: outputs.length,
    };

    // First output wins for each key
    for (const output of outputs) {
      for (const [key, value] of Object.entries(output)) {
        if (!(key in merged) && value !== undefined) {
          merged[key] = value;
        }
      }
    }

    return merged;
  }

  /**
   * Latest-result wins — for each key, use the value from the most
   * recently completed result.
   *
   * Best for: code generation, iterative tasks.
   */
  private mergeLatest(results: FanOutResult[]): Record<string, unknown> {
    // Sort by execution time (longest = most recent)
    const sorted = [...results].sort((a, b) => b.executionTimeMs - a.executionTimeMs);

    const merged: Record<string, unknown> = {
      _merged: true,
      _mergeStrategy: 'latest',
      _sourceCount: results.length,
    };

    // Latest result wins
    if (sorted.length > 0 && sorted[0].output) {
      Object.assign(merged, sorted[0].output);
    }

    return merged;
  }

  // =========================================================================
  // Private: Utilities
  // =========================================================================

  private async emitEvent(type: string, data: Record<string, unknown>): Promise<void> {
    if (!this.config.emitEvents) return;
    try {
      await globalEventBus.emit(
        EventBus.createEvent(type as any, 'result-aggregator', data)
      );
    } catch {
      // Best-effort
    }
  }
}

// =============================================================================
// Factory
// =============================================================================

export function createResultAggregator(config?: Partial<AggregatorConfig>): ResultAggregator {
  return new ResultAggregator(config);
}
