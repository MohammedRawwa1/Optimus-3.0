/**
 * EWC++ (Elastic Weight Consolidation) — Catastrophic Forgetting Prevention
 *
 * Adapted from ruflo-main/v3/@claude-flow/cli/src/memory/ewc-consolidation.ts.
 * Prevents catastrophic forgetting of important patterns during continual learning.
 *
 * Algorithm:
 *   L_total = L_new + (lambda/2) * sum_i(F_i * (theta_i - theta_old_i)^2)
 *
 * Where F_i is a heuristic importance proxy (accumulated squared embedding
 * magnitude per dimension), not true Fisher information — see the honesty
 * note in the original ruflo implementation.
 */

import { Result, success, failure } from '@optimus/core';

// ============================================================================
// Types
// ============================================================================

export interface PatternWeights {
  id: string;
  weights: number[];
  fisherDiagonal: number[];
  importance: number;
  successCount: number;
  failureCount: number;
  lastUpdated: number;
  type: string;
  description?: string;
}

export interface EWCConfig {
  /** Regularization strength (lambda) — default 0.4 */
  lambda: number;
  /** Maximum patterns to track — default 1000 */
  maxPatterns: number;
  /** Decay rate for online Fisher EMA updates — default 0.01 */
  fisherDecayRate: number;
  /** Minimum importance threshold for consolidation protection — default 0.3 */
  importanceThreshold: number;
  /** Enable online EMA updates (EWC++) — default true */
  onlineMode: boolean;
  /** Dimensions of weight vectors — default 384 */
  dimensions: number;
}

export interface ConsolidationResult {
  success: boolean;
  patternsConsolidated: number;
  totalPenalty: number;
  modifiedPatterns: string[];
  protectedPatterns: string[];
  duration: number;
  error?: string;
}

export interface EWCStats {
  totalPatterns: number;
  highImportancePatterns: number;
  avgFisherValue: number;
  maxFisherValue: number;
  consolidationCount: number;
  lastConsolidation: number | null;
  avgPenalty: number;
}

// ============================================================================
// Default Configuration
// ============================================================================

const DEFAULT_EWC_CONFIG: EWCConfig = {
  lambda: 0.4,
  maxPatterns: 1000,
  fisherDecayRate: 0.01,
  importanceThreshold: 0.3,
  onlineMode: true,
  dimensions: 384,
};

// ============================================================================
// EWC Consolidator
// ============================================================================

export class EWCConsolidator {
  private config: EWCConfig;
  private patterns: Map<string, PatternWeights> = new Map();
  private globalFisher: number[] = [];
  private consolidationHistory: { timestamp: number; penalty: number; patterns: number }[] = [];

  constructor(config?: Partial<EWCConfig>) {
    this.config = { ...DEFAULT_EWC_CONFIG, ...config };
    this.globalFisher = new Array(this.config.dimensions).fill(0);
  }

  /**
   * Compute Fisher Information Matrix diagonal approximation
   * Uses squared embedding values as gradient proxy (heuristic importance)
   */
  computeFisherMatrix(
    patterns: { id: string; embedding: number[]; success: boolean }[]
  ): number[] {
    const fisher = new Array(this.config.dimensions).fill(0);
    let sampleCount = 0;

    for (const pattern of patterns) {
      if (!pattern.embedding || pattern.embedding.length === 0 || !pattern.success) continue;
      sampleCount++;
      const len = Math.min(pattern.embedding.length, this.config.dimensions);
      for (let i = 0; i < len; i++) {
        fisher[i] += pattern.embedding[i] * pattern.embedding[i];
      }
    }

    if (sampleCount > 0) {
      for (let i = 0; i < this.config.dimensions; i++) {
        fisher[i] /= sampleCount;
      }
    }

    // EWC++ online EMA update
    if (this.config.onlineMode) {
      const decay = this.config.fisherDecayRate;
      for (let i = 0; i < this.config.dimensions; i++) {
        this.globalFisher[i] = (1 - decay) * this.globalFisher[i] + decay * fisher[i];
      }
    }

    return fisher;
  }

  /**
   * Consolidate new patterns while preserving important existing ones.
   * High-importance patterns get blended (old+new weighted by importance);
   * low-importance patterns get full updates.
   */
  consolidate(
    newPatterns: { id: string; embedding: number[]; type: string; description?: string }[],
    oldPatterns?: PatternWeights[]
  ): ConsolidationResult {
    const startTime = performance.now();
    const result: ConsolidationResult = {
      success: false,
      patternsConsolidated: 0,
      totalPenalty: 0,
      modifiedPatterns: [],
      protectedPatterns: [],
      duration: 0,
    };

    try {
      const existingPatterns = oldPatterns || Array.from(this.patterns.values());

      // Compute Fisher from successful existing patterns
      const fisherInput = existingPatterns
        .filter((p) => p.successCount > p.failureCount)
        .map((p) => ({ id: p.id, embedding: p.weights, success: true }));
      const fisher = this.computeFisherMatrix(fisherInput);

      for (const newPattern of newPatterns) {
        if (!newPattern.embedding || newPattern.embedding.length === 0) continue;

        const existing = this.patterns.get(newPattern.id);

        if (existing) {
          const penalty = this.getPenalty(existing.weights, newPattern.embedding, fisher);
          const importance = this.calculateImportance(existing);

          if (importance > this.config.importanceThreshold && penalty > this.config.lambda) {
            // Protect: constrained blend
            result.protectedPatterns.push(newPattern.id);
            const blendFactor = 1 - importance;
            existing.weights = this.blendWeights(
              existing.weights,
              newPattern.embedding,
              blendFactor,
              fisher
            );
            existing.lastUpdated = Date.now();
            result.modifiedPatterns.push(newPattern.id);
          } else {
            // Full update
            existing.weights = newPattern.embedding.slice(0, this.config.dimensions);
            existing.lastUpdated = Date.now();
            result.modifiedPatterns.push(newPattern.id);
          }

          existing.fisherDiagonal = fisher;
          result.totalPenalty += penalty;
        } else {
          const weights: PatternWeights = {
            id: newPattern.id,
            weights: newPattern.embedding.slice(0, this.config.dimensions),
            fisherDiagonal: fisher,
            importance: 0.5,
            successCount: 0,
            failureCount: 0,
            lastUpdated: Date.now(),
            type: newPattern.type,
            description: newPattern.description,
          };
          this.patterns.set(newPattern.id, weights);
          result.modifiedPatterns.push(newPattern.id);
        }

        result.patternsConsolidated++;
      }

      if (this.patterns.size > this.config.maxPatterns) {
        this.prunePatterns();
      }

      this.consolidationHistory.push({
        timestamp: Date.now(),
        penalty: result.totalPenalty,
        patterns: result.patternsConsolidated,
      });

      result.success = true;
      result.duration = performance.now() - startTime;
    } catch (error) {
      result.error = error instanceof Error ? error.message : String(error);
      result.duration = performance.now() - startTime;
    }

    return result;
  }

  /**
   * EWC penalty: (lambda/2) * sum_i(F_i * (theta_i - theta_old_i)^2)
   */
  getPenalty(oldWeights: number[], newWeights: number[], fisher?: number[]): number {
    const fisherDiag = fisher || this.globalFisher;
    const len = Math.min(oldWeights.length, newWeights.length, fisherDiag.length);
    let penalty = 0;
    for (let i = 0; i < len; i++) {
      const diff = newWeights[i] - oldWeights[i];
      penalty += fisherDiag[i] * diff * diff;
    }
    return (this.config.lambda / 2) * penalty;
  }

  /** Record a gradient sample and update pattern counts */
  recordGradient(patternId: string, gradients: number[], success: boolean): void {
    const pattern = this.patterns.get(patternId);
    if (pattern) {
      if (success) pattern.successCount++;
      else pattern.failureCount++;
      pattern.importance = this.calculateImportance(pattern);
    }

    if (this.config.onlineMode && success) {
      const decay = this.config.fisherDecayRate;
      const len = Math.min(gradients.length, this.config.dimensions);
      for (let i = 0; i < len; i++) {
        this.globalFisher[i] = (1 - decay) * this.globalFisher[i] + decay * gradients[i] * gradients[i];
      }
    }
  }

  /** Update Fisher from SONA confidence changes */
  updateFisherFromConfidences(
    changes: { id: string; embedding: number[]; oldConf: number; newConf: number }[]
  ): void {
    if (changes.length === 0) return;

    const alpha = this.config.fisherDecayRate;
    const currentFisher = new Array(this.config.dimensions).fill(0);
    let sampleCount = 0;

    for (const change of changes) {
      if (!change.embedding || change.embedding.length === 0) continue;
      const delta = Math.abs(change.newConf - change.oldConf);
      if (delta === 0) continue;
      sampleCount++;
      const len = Math.min(change.embedding.length, this.config.dimensions);
      for (let i = 0; i < len; i++) {
        const grad = change.embedding[i] * delta;
        currentFisher[i] += grad * grad;
      }
    }

    if (sampleCount > 0) {
      for (let i = 0; i < this.config.dimensions; i++) {
        currentFisher[i] /= sampleCount;
      }
    }

    for (let i = 0; i < this.config.dimensions; i++) {
      this.globalFisher[i] = alpha * this.globalFisher[i] + (1 - alpha) * currentFisher[i];
    }
  }

  /** Compute consolidation penalty for a proposed confidence update */
  computeConfidencePenalty(oldConfidence: number, newConfidence: number): number {
    let avgFisher = 0;
    for (let i = 0; i < this.globalFisher.length; i++) {
      avgFisher += this.globalFisher[i];
    }
    avgFisher = this.globalFisher.length > 0 ? avgFisher / this.globalFisher.length : 0;
    const diff = newConfidence - oldConfidence;
    return (this.config.lambda / 2) * avgFisher * diff * diff;
  }

  getStats(): EWCStats {
    let totalFisher = 0;
    let maxFisher = 0;
    let highImportance = 0;

    for (let i = 0; i < this.globalFisher.length; i++) {
      totalFisher += this.globalFisher[i];
      if (this.globalFisher[i] > maxFisher) maxFisher = this.globalFisher[i];
    }

    for (const pattern of this.patterns.values()) {
      if (this.calculateImportance(pattern) > this.config.importanceThreshold) {
        highImportance++;
      }
    }

    const totalPenalty = this.consolidationHistory.reduce((sum, h) => sum + h.penalty, 0);
    const avgPenalty =
      this.consolidationHistory.length > 0
        ? totalPenalty / this.consolidationHistory.length
        : 0;

    return {
      totalPatterns: this.patterns.size,
      highImportancePatterns: highImportance,
      avgFisherValue:
        this.globalFisher.length > 0 ? totalFisher / this.globalFisher.length : 0,
      maxFisherValue: maxFisher,
      consolidationCount: this.consolidationHistory.length,
      lastConsolidation:
        this.consolidationHistory.length > 0
          ? this.consolidationHistory[this.consolidationHistory.length - 1].timestamp
          : null,
      avgPenalty,
    };
  }

  getPatternWeights(id: string): PatternWeights | undefined {
    return this.patterns.get(id);
  }

  getAllPatterns(): PatternWeights[] {
    return Array.from(this.patterns.values());
  }

  setLambda(lambda: number): void {
    this.config.lambda = lambda;
  }

  getLambda(): number {
    return this.config.lambda;
  }

  resetFisher(): void {
    this.globalFisher = new Array(this.config.dimensions).fill(0);
  }

  clear(): void {
    this.patterns.clear();
    this.globalFisher = new Array(this.config.dimensions).fill(0);
    this.consolidationHistory = [];
  }

  // ============================================================================
  // Private
  // ============================================================================

  private calculateImportance(pattern: PatternWeights): number {
    const total = pattern.successCount + pattern.failureCount;
    if (total === 0) return 0.5;
    const successRate = (pattern.successCount + 1) / (total + 2);
    const hoursSinceUpdate = (Date.now() - pattern.lastUpdated) / (1000 * 60 * 60);
    const recencyFactor = Math.exp(-hoursSinceUpdate / 168);
    return successRate * 0.7 + recencyFactor * 0.3;
  }

  private blendWeights(
    oldWeights: number[],
    newWeights: number[],
    blendFactor: number,
    fisher: number[]
  ): number[] {
    const len = Math.min(oldWeights.length, newWeights.length, this.config.dimensions);
    const result = new Array(len);
    let maxF = 0;
    for (let i = 0; i < len; i++) {
      if (fisher[i] > maxF) maxF = fisher[i];
    }
    const normFactor = maxF > 0 ? 1 / maxF : 1;
    for (let i = 0; i < len; i++) {
      const fisherWeight = fisher[i] * normFactor;
      const adjustedBlend = blendFactor * (1 - fisherWeight * 0.5);
      result[i] = oldWeights[i] * (1 - adjustedBlend) + newWeights[i] * adjustedBlend;
    }
    return result;
  }

  private prunePatterns(): void {
    if (this.patterns.size <= this.config.maxPatterns) return;
    const sorted = Array.from(this.patterns.entries())
      .map(([id, p]) => ({ id, importance: this.calculateImportance(p) }))
      .sort((a, b) => a.importance - b.importance);
    const toRemove = this.patterns.size - this.config.maxPatterns;
    for (let i = 0; i < toRemove; i++) {
      this.patterns.delete(sorted[i].id);
    }
  }
}

// Factory
export function createEWCConsolidator(config?: Partial<EWCConfig>): EWCConsolidator {
  return new EWCConsolidator(config);
}
