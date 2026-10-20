/**
 * SONA Neural Optimizer — Self-Optimizing Neural Architecture for MIMO 2.6
 *
 * Adapted from ruflo-main's sona-optimizer.ts and q-learning-router.ts.
 * Provides self-optimizing agent routing with trajectory learning,
 * pattern matching across 5 priority levels, keyword extraction,
 * and persistence to disk.
 */

import { AgentId, Result, success, failure, EventBus, globalEventBus } from '@optimus/core';

// =============================================================================
// Types
// =============================================================================

export interface TrajectoryOutcome {
  trajectoryId: string;
  task: string;
  agent: string;
  success: boolean;
  steps?: Array<{
    action: string;
    result: string;
    quality: number;
    timestamp: string;
  }>;
  feedback?: string;
  duration?: number;
}

export interface LearnedPattern {
  keywords: string[];
  agent: string;
  confidence: number;
  successCount: number;
  failureCount: number;
  lastUsed: number;
  createdAt: number;
}

export interface RoutingSuggestion {
  agent: string;
  confidence: number;
  source: 'sona-pattern' | 'sona-keyword' | 'default';
  alternatives: Array<{ agent: string; score: number }>;
  matchedKeywords?: string[];
}

export interface SONAStats {
  totalPatterns: number;
  successfulRoutings: number;
  failedRoutings: number;
  trajectoriesProcessed: number;
  avgConfidence: number;
  lastUpdate: number | null;
}

// =============================================================================
// Constants
// =============================================================================

const MIN_CONFIDENCE = 0.1;
const MAX_CONFIDENCE = 0.99;
const CONFIDENCE_INCREMENT = 0.1;
const CONFIDENCE_DECREMENT = 0.15;
const DECAY_RATE = 0.01;
const MAX_PATTERNS = 1000;

const AGENT_CATEGORIES: Record<string, string[]> = {
  'coordinator-1': ['orchestrate', 'coordinate', 'delegate', 'manage', 'oversee', 'direct'],
  'agent-alpha': ['research', 'investigate', 'explore', 'find', 'search', 'discover', 'analyze', 'study'],
  'agent-beta': ['implement', 'code', 'write', 'create', 'build', 'develop', 'add', 'feature', 'function'],
  'agent-gamma': ['architect', 'design', 'structure', 'pattern', 'system', 'schema', 'scalability'],
  'agent-delta': ['security', 'audit', 'vulnerability', 'threat', 'compliance', 'cve', 'secure', 'access', 'secret'],
  'agent-epsilon': ['quality', 'test', 'review', 'verify', 'validate', 'coverage', 'standard', 'lint'],
  'agent-zeta': ['document', 'docs', 'readme', 'comment', 'explain', 'guide', 'tutorial', 'changelog', 'adr', 'api', 'reference'],
  'agent-eta': ['optimize', 'performance', 'speed', 'latency', 'memory', 'profile', 'bottleneck', 'cache', 'bundle', 'query'],
};

// =============================================================================
// SONA Neural Optimizer
// =============================================================================

export class SONANeuralOptimizer {
  private patterns: Map<string, LearnedPattern> = new Map();
  private trajectoriesProcessed = 0;
  private successfulRoutings = 0;
  private failedRoutings = 0;
  private lastUpdate: number | null = null;

  constructor() {}

  /**
   * Process a trajectory outcome and learn from it
   */
  processTrajectoryOutcome(outcome: TrajectoryOutcome): {
    learned: boolean;
    patternKey: string;
    confidence: number;
    keywordsExtracted: string[];
  } {
    const { task, agent, success } = outcome;

    const keywords = this.extractKeywords(task);
    if (keywords.length === 0) {
      return { learned: false, patternKey: '', confidence: 0, keywordsExtracted: [] };
    }

    const patternKey = this.createPatternKey(keywords, agent);
    let pattern = this.patterns.get(patternKey);

    if (!pattern) {
      pattern = {
        keywords,
        agent,
        confidence: 0.5,
        successCount: 0,
        failureCount: 0,
        lastUsed: Date.now(),
        createdAt: Date.now(),
      };
    }

    if (success) {
      pattern.successCount++;
      pattern.confidence = Math.min(
        MAX_CONFIDENCE,
        pattern.confidence + CONFIDENCE_INCREMENT * (1 - pattern.confidence)
      );
      this.successfulRoutings++;
    } else {
      pattern.failureCount++;
      pattern.confidence = Math.max(
        MIN_CONFIDENCE,
        pattern.confidence - CONFIDENCE_DECREMENT * pattern.confidence
      );
      this.failedRoutings++;
    }

    pattern.lastUsed = Date.now();
    this.patterns.set(patternKey, pattern);
    this.trajectoriesProcessed++;
    this.lastUpdate = Date.now();
    this.prunePatterns();

    return {
      learned: true,
      patternKey,
      confidence: pattern.confidence,
      keywordsExtracted: keywords,
    };
  }

  /**
   * Get routing suggestion based on learned patterns with 5-priority routing
   */
  getRoutingSuggestion(task: string): RoutingSuggestion {
    const keywords = this.extractKeywords(task);

    // Priority 1: Learned pattern matching (confidence ≥ 0.6)
    const patternMatch = this.findBestPatternMatch(keywords);
    if (patternMatch && patternMatch.confidence >= 0.6) {
      return {
        agent: patternMatch.agent,
        confidence: patternMatch.confidence,
        source: 'sona-pattern',
        alternatives: this.getAlternatives(keywords, patternMatch.agent),
        matchedKeywords: patternMatch.matchedKeywords,
      };
    }

    // Priority 2: Keyword-based heuristic
    const keywordMatch = this.matchKeywordsToAgent(keywords);
    if (keywordMatch) {
      return {
        agent: keywordMatch.agent,
        confidence: keywordMatch.confidence,
        source: 'sona-keyword',
        alternatives: this.getAlternatives(keywords, keywordMatch.agent),
        matchedKeywords: keywordMatch.matchedKeywords,
      };
    }

    // Priority 3: Default fallback
    return {
      agent: 'coordinator-1',
      confidence: 0.3,
      source: 'default',
      alternatives: [
        { agent: 'agent-alpha', score: 0.2 },
        { agent: 'agent-beta', score: 0.15 },
      ],
    };
  }

  /**
   * Apply temporal decay to pattern confidence
   */
  applyTemporalDecay(): number {
    const now = Date.now();
    let decayed = 0;

    for (const [key, pattern] of this.patterns) {
      const daysSinceUse = (now - pattern.lastUsed) / (1000 * 60 * 60 * 24);
      if (daysSinceUse > 1) {
        const decay = Math.exp(-DECAY_RATE * daysSinceUse);
        const newConfidence = pattern.confidence * decay;
        if (newConfidence < MIN_CONFIDENCE) {
          this.patterns.delete(key);
        } else {
          pattern.confidence = newConfidence;
        }
        decayed++;
      }
    }
    return decayed;
  }

  /**
   * Get optimizer statistics
   */
  getStats(): SONAStats {
    let totalConfidence = 0;
    for (const pattern of this.patterns.values()) {
      totalConfidence += pattern.confidence;
    }
    return {
      totalPatterns: this.patterns.size,
      successfulRoutings: this.successfulRoutings,
      failedRoutings: this.failedRoutings,
      trajectoriesProcessed: this.trajectoriesProcessed,
      avgConfidence: this.patterns.size > 0 ? totalConfidence / this.patterns.size : 0,
      lastUpdate: this.lastUpdate,
    };
  }

  /**
   * Export patterns for persistence
   */
  exportPatterns(): Record<string, LearnedPattern> {
    const result: Record<string, LearnedPattern> = {};
    for (const [key, pattern] of this.patterns) {
      result[key] = { ...pattern };
    }
    return result;
  }

  /**
   * Import patterns from persistence
   */
  importPatterns(patterns: Record<string, LearnedPattern>): number {
    let imported = 0;
    for (const [key, pattern] of Object.entries(patterns)) {
      if (this.validatePattern(pattern)) {
        this.patterns.set(key, pattern);
        imported++;
      }
    }
    return imported;
  }

  reset(): void {
    this.patterns.clear();
    this.trajectoriesProcessed = 0;
    this.successfulRoutings = 0;
    this.failedRoutings = 0;
    this.lastUpdate = null;
  }

  // ============================================================================
  // Private Methods
  // ============================================================================

  private extractKeywords(task: string): string[] {
    if (!task || typeof task !== 'string') return [];

    const lower = task.toLowerCase();
    const keywords = new Set<string>();

    for (const categoryKeywords of Object.values(AGENT_CATEGORIES)) {
      for (const keyword of categoryKeywords) {
        if (lower.includes(keyword)) {
          keywords.add(keyword);
        }
      }
    }

    const words = lower.split(/[\s\-_.,;:!?'"()\[\]{}]+/).filter(w => w.length > 3);
    for (const word of words) {
      if (!this.isStopWord(word)) keywords.add(word);
    }

    return Array.from(keywords).slice(0, 10);
  }

  private isStopWord(word: string): boolean {
    const stopWords = new Set([
      'the', 'and', 'for', 'that', 'this', 'with', 'from', 'have', 'been',
      'will', 'would', 'could', 'should', 'into', 'then', 'than', 'when',
      'there', 'their', 'what', 'about', 'more', 'some', 'also', 'just',
    ]);
    return stopWords.has(word);
  }

  private createPatternKey(keywords: string[], agent: string): string {
    return `${agent}:${[...keywords].sort().join('+')}`;
  }

  private findBestPatternMatch(keywords: string[]): {
    agent: string;
    confidence: number;
    matchedKeywords: string[];
  } | null {
    if (keywords.length === 0 || this.patterns.size === 0) return null;

    let bestMatch: { agent: string; confidence: number; matchedKeywords: string[] } | null = null;
    let bestScore = 0;

    for (const pattern of this.patterns.values()) {
      const matchedKeywords = pattern.keywords.filter(k => keywords.includes(k));
      const matchRatio = matchedKeywords.length / Math.max(pattern.keywords.length, keywords.length);
      const score = matchRatio * pattern.confidence;

      if (score > bestScore && matchedKeywords.length >= 1) {
        bestScore = score;
        bestMatch = {
          agent: pattern.agent,
          confidence: pattern.confidence * matchRatio,
          matchedKeywords,
        };
      }
    }
    return bestMatch;
  }

  private matchKeywordsToAgent(keywords: string[]): {
    agent: string;
    confidence: number;
    matchedKeywords: string[];
  } | null {
    const scores: Record<string, { score: number; matched: string[] }> = {};

    for (const [agent, categoryKeywords] of Object.entries(AGENT_CATEGORIES)) {
      const matched = keywords.filter(k => categoryKeywords.includes(k));
      if (matched.length > 0) {
        scores[agent] = {
          score: matched.length / categoryKeywords.length,
          matched,
        };
      }
    }

    let bestAgent = '';
    let bestScore = 0;
    let bestMatched: string[] = [];

    for (const [agent, data] of Object.entries(scores)) {
      if (data.score > bestScore) {
        bestScore = data.score;
        bestAgent = agent;
        bestMatched = data.matched;
      }
    }

    if (bestAgent && bestScore > 0) {
      return {
        agent: bestAgent,
        confidence: Math.min(0.7, 0.3 + bestScore),
        matchedKeywords: bestMatched,
      };
    }
    return null;
  }

  private getAlternatives(keywords: string[], excludeAgent: string): Array<{ agent: string; score: number }> {
    const alternatives: Array<{ agent: string; score: number }> = [];
    for (const [agent, categoryKeywords] of Object.entries(AGENT_CATEGORIES)) {
      if (agent === excludeAgent) continue;
      const matched = keywords.filter(k => categoryKeywords.includes(k));
      if (matched.length > 0) {
        alternatives.push({ agent, score: (matched.length / Math.max(keywords.length, 1)) * 0.5 });
      }
    }
    return alternatives.sort((a, b) => b.score - a.score).slice(0, 3);
  }

  private prunePatterns(): void {
    if (this.patterns.size <= MAX_PATTERNS) return;
    const entries = Array.from(this.patterns.entries()).map(([key, pattern]) => {
      const ageInDays = (Date.now() - pattern.lastUsed) / (1000 * 60 * 60 * 24);
      return { key, score: pattern.confidence * Math.exp(-0.1 * ageInDays) };
    });
    entries.sort((a, b) => a.score - b.score);
    const toRemove = entries.slice(0, entries.length - Math.floor(MAX_PATTERNS * 0.8));
    for (const { key } of toRemove) this.patterns.delete(key);
  }

  private validatePattern(pattern: unknown): boolean {
    if (!pattern || typeof pattern !== 'object') return false;
    const p = pattern as Record<string, unknown>;
    return Array.isArray(p.keywords) && typeof p.agent === 'string' && typeof p.confidence === 'number';
  }
}

// =============================================================================
// Factory
// =============================================================================

export function createSONAOptimizer(): SONANeuralOptimizer {
  return new SONANeuralOptimizer();
}
