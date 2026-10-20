/**
 * Pattern Extractor — Learning Cycle Engine
 *
 * Adapted from Second Brain 2.0's `/learn → /review → /grow` workflow:
 * - extract-insights.js: Domain expertise, conversation patterns, workflow extraction
 * - brain-health/: Pattern confidence tracking, growth metrics
 * - memory/patterns/: Pattern registry with confidence levels
 *
 * Enables agents to continuously learn from their work, extract
 * reusable patterns, and track brain health/growth over time.
 */

import { EventBus, globalEventBus } from '@optimus/core';
import type { MemoryStore } from '@optimus/second-brain';

// =============================================================================
// Types
// =============================================================================

export type PatternType =
  | 'workflow'
  | 'code-pattern'
  | 'architecture'
  | 'debugging'
  | 'configuration'
  | 'testing'
  | 'security'
  | 'performance'
  | 'integration'
  | 'domain-knowledge';

export type ConfidenceLevel = 'low' | 'medium' | 'high' | 'verified';

export interface Pattern {
  id: string;
  type: PatternType;
  title: string;
  description: string;
  content: string;
  tags: string[];
  confidence: ConfidenceLevel;
  confidenceScore: number; // 0-1
  source: string;
  sourceUrl?: string;
  occurrences: number;
  lastUsed: string;
  createdAt: string;
  updatedAt: string;
  relatedPatterns: string[];
  /** How many times this pattern was successfully applied */
  successCount: number;
  /** How many times this pattern failed when applied */
  failureCount: number;
}

export interface ExtractionInput {
  taskDescription: string;
  agentOutput: string;
  toolUsed?: string;
  duration?: number;
  outcome: 'success' | 'failure' | 'partial';
  tags: string[];
  source: string;
}

export interface ExtractionResult {
  patterns: Pattern[];
  stats: ExtractionStats;
}

export interface ExtractionStats {
  patternsExtracted: number;
  highConfidencePatterns: number;
  newTypes: PatternType[];
  topTags: Array<{ tag: string; count: number }>;
}

export interface BrainHealthMetrics {
  totalPatterns: number;
  byType: Record<PatternType, number>;
  byConfidence: Record<ConfidenceLevel, number>;
  totalSuccesses: number;
  totalFailures: number;
  successRate: number;
  growthRate: number;
  topPatterns: Pattern[];
  lastLearningSession: string | null;
  recentActivity: Array<{ date: string; count: number }>;
  recommendations: string[];
}

// =============================================================================
// Pattern Extractor
// =============================================================================

export class PatternExtractor {
  private patterns: Map<string, Pattern> = new Map();
  private extractionCounter = 0;
  private learningSessions: string[] = [];

  constructor(private memoryStore?: MemoryStore) {}

  // ===========================================================================
  // Pattern Extraction
  // ===========================================================================

  /**
   * Extract patterns from an agent's work output.
   * Analyzes task description + output to identify reusable knowledge.
   */
  extract(input: ExtractionInput): ExtractionResult {
    const extracted: Pattern[] = [];
    const typesFound = new Set<PatternType>();

    // ── 1. Detect pattern type from task description ──────────────────────
    const taskLower = input.taskDescription.toLowerCase();
    let detectedType: PatternType = 'domain-knowledge';

    if (/(workflow|process|pipeline|step|sequence)/.test(taskLower)) detectedType = 'workflow';
    else if (/(pattern|idiom|convention|style)/.test(taskLower)) detectedType = 'code-pattern';
    else if (/(architecture|design|structure|component)/.test(taskLower)) detectedType = 'architecture';
    else if (/(debug|fix|error|bug|issue|crash)/.test(taskLower)) detectedType = 'debugging';
    else if (/(config|setup|install|deploy|env)/.test(taskLower)) detectedType = 'configuration';
    else if (/(test|spec|coverage|assert)/.test(taskLower)) detectedType = 'testing';
    else if (/(security|auth|vulnerability|audit)/.test(taskLower)) detectedType = 'security';
    else if (/(performance|speed|latency|optimize|memory)/.test(taskLower)) detectedType = 'performance';
    else if (/(integrat|api|connect|bridge|plugin)/.test(taskLower)) detectedType = 'integration';

    typesFound.add(detectedType);

    // ── 2. Generate pattern title from task ───────────────────────────────
    const title = this.generatePatternTitle(input.taskDescription, detectedType);

    // ── 3. Determine confidence based on outcome ──────────────────────────
    const confidenceScore = this.calculateConfidence(input);
    const confidence = this.scoreToLevel(confidenceScore);

    // ── 4. Extract key tags ───────────────────────────────────────────────
    const tags = this.extractTags(input);

    // ── 5. Create the pattern ─────────────────────────────────────────────
    const patternId = `pattern-${++this.extractionCounter}-${Date.now().toString(36)}`;
    const now = new Date().toISOString();

    const pattern: Pattern = {
      id: patternId,
      type: detectedType,
      title,
      description: this.generateDescription(input, detectedType),
      content: this.summarizeOutput(input.agentOutput),
      tags,
      confidence,
      confidenceScore,
      source: input.source,
      occurrences: 1,
      lastUsed: now,
      createdAt: now,
      updatedAt: now,
      relatedPatterns: [],
      successCount: input.outcome === 'success' ? 1 : 0,
      failureCount: input.outcome === 'failure' ? 1 : 0,
    };

    // Check for similar existing patterns to merge with
    const existing = this.findSimilar(input.taskDescription, detectedType);
    if (existing) {
      existing.occurrences++;
      existing.lastUsed = now;
      existing.updatedAt = now;
      if (input.outcome === 'success') existing.successCount++;
      else existing.failureCount++;
      existing.confidenceScore = this.recalculateConfidence(existing);
      existing.confidence = this.scoreToLevel(existing.confidenceScore);
      this.patterns.set(existing.id, existing);
      extracted.push(existing);

      // Sync updated pattern back to MemoryStore immediately (delete old, insert new)
      if (this.memoryStore) {
        // Remove stale entries for this pattern
        const stale = this.memoryStore.query({ type: 'pattern', limit: 1000 });
        for (const s of stale) {
          if (s.metadata?.patternId === existing.id) {
            this.memoryStore.delete(s.id);
          }
        }
        // Insert fresh entry with full JSON
        const patternJson = JSON.stringify(existing);
        this.memoryStore.store({
          type: 'pattern',
          content: `[${existing.type}] ${existing.title}: ${existing.description}`,
          tags: [...existing.tags, existing.type],
          source: `pattern-extractor:${input.source}`,
          confidence: existing.confidenceScore,
          metadata: {
            patternId: existing.id,
            patternJson,
            fullPattern: true,
            successCount: existing.successCount,
            failureCount: existing.failureCount,
            occurrences: existing.occurrences,
          },
        });
      }
    } else {
      this.patterns.set(patternId, pattern);
      extracted.push(pattern);
    }

    // Persist to memory store (full pattern JSON in metadata for reconstruction)
    if (this.memoryStore) {
      const patternJson = JSON.stringify(pattern);
      this.memoryStore.store({
        type: 'pattern',
        content: `[${detectedType}] ${title}: ${pattern.description}`,
        tags: [...tags, detectedType, ...(input.outcome === 'success' ? ['success'] : [])],
        source: `pattern-extractor:${input.source}`,
        confidence: confidenceScore,
        metadata: {
          patternId,
          outcome: input.outcome,
          patternJson,
          fullPattern: true,
        },
      });
    }

    // ── 6. Emit event ────────────────────────────────────────────────────
    globalEventBus.emit(
      EventBus.createEvent('brain:pattern-extracted', 'pattern-extractor', {
        patternId,
        type: detectedType,
        title,
        confidence,
        outcome: input.outcome,
      })
    );

    const stats: ExtractionStats = {
      patternsExtracted: extracted.length,
      highConfidencePatterns: extracted.filter(p => p.confidence === 'high' || p.confidence === 'verified').length,
      newTypes: Array.from(typesFound),
      topTags: this.getTopTags(),
    };

    return { patterns: extracted, stats };
  }

  // ===========================================================================
  // Brain Health
  // ===========================================================================

  /**
   * Get comprehensive brain health metrics — adapted from Second Brain's
   * brain-health/ pattern-confidence.md and growth-log.md.
   */
  getBrainHealth(): BrainHealthMetrics {
    const allPatterns = Array.from(this.patterns.values());

    const byType = {} as Record<PatternType, number>;
    const byConfidence = {} as Record<ConfidenceLevel, number>;
    let totalSuccesses = 0;
    let totalFailures = 0;

    for (const p of allPatterns) {
      byType[p.type] = (byType[p.type] || 0) + 1;
      byConfidence[p.confidence] = (byConfidence[p.confidence] || 0) + 1;
      totalSuccesses += p.successCount;
      totalFailures += p.failureCount;
    }

    const totalAttempts = totalSuccesses + totalFailures;
    const successRate = totalAttempts > 0 ? totalSuccesses / totalAttempts : 0;

    // Growth rate: patterns added in last 7 days vs all time
    const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const recentPatterns = allPatterns.filter(p => new Date(p.createdAt).getTime() > sevenDaysAgo);
    const growthRate = allPatterns.length > 0 ? recentPatterns.length / Math.max(allPatterns.length, 1) : 0;

    // Top patterns by confidence score
    const topPatterns = [...allPatterns]
      .sort((a, b) => b.confidenceScore - a.confidenceScore)
      .slice(0, 5);

    // Recent activity (last 30 days by week)
    const thirtyDaysAgo = Date.now() - 30 * 24 * 60 * 60 * 1000;
    const activityByDay = new Map<string, number>();
    for (const p of allPatterns) {
      const date = new Date(p.lastUsed).toISOString().slice(0, 10);
      if (new Date(p.lastUsed).getTime() > thirtyDaysAgo) {
        activityByDay.set(date, (activityByDay.get(date) || 0) + 1);
      }
    }
    const recentActivity = Array.from(activityByDay.entries())
      .map(([date, count]) => ({ date, count }))
      .sort((a, b) => a.date.localeCompare(b.date));

    // Generate recommendations
    const recommendations: string[] = [];
    if (allPatterns.length < 5) {
      recommendations.push('Build your pattern library — extract patterns after every task with /learn');
    }
    if (byConfidence['verified'] === undefined || (byConfidence['verified'] || 0) < 3) {
      recommendations.push('Verify patterns by applying them successfully 3+ times to reach "verified" confidence');
    }
    if (successRate < 0.7) {
      recommendations.push('Pattern success rate is low — review failing patterns and refine them');
    }
    const unusedPatterns = allPatterns.filter(p => {
      const daysSinceUse = (Date.now() - new Date(p.lastUsed).getTime()) / (24 * 60 * 60 * 1000);
      return daysSinceUse > 30;
    });
    if (unusedPatterns.length > 5) {
      recommendations.push(`${unusedPatterns.length} patterns unused for 30+ days — consider archiving or removing`);
    }
    if (allPatterns.length === 0) {
      recommendations.push('Start by completing a task, then run pattern extraction to seed your brain');
    }

    return {
      totalPatterns: allPatterns.length,
      byType,
      byConfidence,
      totalSuccesses,
      totalFailures,
      successRate,
      growthRate,
      topPatterns,
      lastLearningSession: this.learningSessions.length > 0 ? this.learningSessions[this.learningSessions.length - 1] : null,
      recentActivity,
      recommendations,
    };
  }

  /**
   * Format brain health as a readable dashboard — adapted from /grow command.
   */
  formatBrainHealth(metrics: BrainHealthMetrics): string {
    const lines: string[] = [];

    lines.push('🧠 Brain Health Dashboard');
    lines.push('='.repeat(50));
    lines.push('');

    // Pattern count
    lines.push(`Total Patterns: ${metrics.totalPatterns}`);
    lines.push(`Success Rate:   ${(metrics.successRate * 100).toFixed(0)}% (${metrics.totalSuccesses} successes / ${metrics.totalFailures} failures)`);
    lines.push(`Growth Rate:    ${(metrics.growthRate * 100).toFixed(0)}% (7-day growth)`);
    lines.push(`Learning Sessions: ${this.learningSessions.length}`);
    lines.push('');

    // By type
    if (Object.keys(metrics.byType).length > 0) {
      lines.push('📂 Patterns by Type:');
      const sorted = Object.entries(metrics.byType).sort((a, b) => b[1] - a[1]);
      for (const [type, count] of sorted) {
        const bar = '█'.repeat(Math.min(count, 20)) + '░'.repeat(Math.max(0, 20 - count));
        lines.push(`  ${type.padEnd(18)} ${bar} ${count}`);
      }
      lines.push('');
    }

    // By confidence
    if (Object.keys(metrics.byConfidence).length > 0) {
      lines.push('🎯 Confidence Distribution:');
      const levels: ConfidenceLevel[] = ['verified', 'high', 'medium', 'low'];
      for (const level of levels) {
        const count = metrics.byConfidence[level] || 0;
        const icon = level === 'verified' ? '🔒' : level === 'high' ? '🟢' : level === 'medium' ? '🟡' : '🔴';
        lines.push(`  ${icon} ${level.padEnd(10)} ${count}`);
      }
      lines.push('');
    }

    // Top patterns
    if (metrics.topPatterns.length > 0) {
      lines.push('🏆 Top Patterns:');
      for (let i = 0; i < metrics.topPatterns.length; i++) {
        const p = metrics.topPatterns[i];
        lines.push(`  ${i + 1}. [${p.type}] ${p.title} — ${(p.confidenceScore * 100).toFixed(0)}% confidence (used ${p.occurrences}x)`);
      }
      lines.push('');
    }

    // Recommendations
    if (metrics.recommendations.length > 0) {
      lines.push('💡 Recommendations:');
      for (const rec of metrics.recommendations) {
        lines.push(`  → ${rec}`);
      }
      lines.push('');
    }

    // Recent activity
    if (metrics.recentActivity.length > 0) {
      lines.push('📊 Recent Activity (30 days):');
      for (const day of metrics.recentActivity.slice(-14)) {
        const bar = '▇'.repeat(day.count);
        lines.push(`  ${day.date} ${bar} ${day.count}`);
      }
    }

    return lines.join('\n');
  }

  // ===========================================================================
  // Session Management
  // ===========================================================================

  /**
   * Record a learning session — called after completing a /learn cycle.
   */
  recordLearningSession(): void {
    this.learningSessions.push(new Date().toISOString());
  }

  /**
   * Create a learning session summary — adapted from Second Brain /learn command.
   */
  createLearningSummary(patterns: Pattern[]): string {
    const lines: string[] = [];

    lines.push('# Learning Session Summary');
    lines.push('');
    lines.push(`Date: ${new Date().toISOString()}`);
    lines.push(`Patterns Extracted: ${patterns.length}`);
    lines.push('');

    for (const pattern of patterns) {
      lines.push(`## [${pattern.type}] ${pattern.title}`);
      lines.push(`- Confidence: ${pattern.confidence} (${(pattern.confidenceScore * 100).toFixed(0)}%)`);
      lines.push(`- Source: ${pattern.source}`);
      lines.push(`- Tags: ${pattern.tags.join(', ')}`);
      lines.push('');
      lines.push(pattern.description);
      lines.push('');
      lines.push('---');
      lines.push('');
    }

    return lines.join('\n');
  }

  // ===========================================================================
  // Query
  // ===========================================================================

  /**
   * Search patterns by query
   */
  search(query: string): Pattern[] {
    const q = query.toLowerCase();
    return Array.from(this.patterns.values()).filter(
      p =>
        p.title.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.tags.some(t => t.toLowerCase().includes(q)) ||
        p.type.toLowerCase().includes(q)
    );
  }

  /**
   * Get patterns by type
   */
  getByType(type: PatternType): Pattern[] {
    return Array.from(this.patterns.values()).filter(p => p.type === type);
  }

  /**
   * Get pattern by ID
   */
  get(id: string): Pattern | undefined {
    return this.patterns.get(id);
  }

  /**
   * List all patterns
   */
  listAll(): Pattern[] {
    return Array.from(this.patterns.values());
  }

  /**
   * Get total pattern count
   */
  get count(): number {
    return this.patterns.size;
  }

  /**
   * Clear all patterns
   */
  clear(): void {
    this.patterns.clear();
    this.learningSessions = [];
    this.extractionCounter = 0;
  }

  // ===========================================================================
  // Persistence — MemoryStore integration
  // ===========================================================================

  /**
   * Export all patterns as JSON
   */
  exportData(): { patterns: Pattern[]; sessions: string[]; counter: number } {
    return {
      patterns: Array.from(this.patterns.values()),
      sessions: this.learningSessions,
      counter: this.extractionCounter,
    };
  }

  /**
   * Import patterns from JSON
   */
  importData(data: { patterns: Pattern[]; sessions: string[]; counter: number }): void {
    for (const pattern of data.patterns) {
      this.patterns.set(pattern.id, pattern);
    }
    this.learningSessions = data.sessions;
    this.extractionCounter = data.counter;
  }

  /**
   * Load all patterns from the MemoryStore into this instance.
   * Reconstructs full Pattern objects from stored JSON in metadata.
   * Patterns are deduplicated by ID — in-memory wins over stored.
   *
   * Returns the number of patterns loaded from memory.
   */
  syncFromMemory(): number {
    if (!this.memoryStore) return 0;

    const entries = this.memoryStore.query({
      type: 'pattern',
      limit: 10000,
    });

    let loaded = 0;
    let skipped = 0;

    for (const entry of entries) {
      // Try to reconstruct from full pattern JSON (preferred)
      const patternJson = entry.metadata?.patternJson as string | undefined;
      if (patternJson) {
        try {
          const pattern: Pattern = JSON.parse(patternJson);
          // Skip if already in memory (in-memory is authoritative)
          if (this.patterns.has(pattern.id)) {
            skipped++;
            continue;
          }
          this.patterns.set(pattern.id, pattern);
          loaded++;
          continue;
        } catch {
          // Fall through to partial reconstruction
        }
      }

      // Partial reconstruction from entry fields (backward compat)
      const patternId = entry.metadata?.patternId as string | undefined;
      if (patternId && !this.patterns.has(patternId)) {
        // Parse type from content: "[detectedType] title: description"
        const typeMatch = entry.content.match(/^\[(\w[\w-]*)\]/);
        const detectedType = (typeMatch?.[1] || 'domain-knowledge') as PatternType;
        const title = entry.content.replace(/^\[[^\]]+\]\s*/, '').split(':')[0] || entry.content;
        const description = entry.content;
        const outcome = entry.metadata?.outcome as string || 'success';

        const pattern: Pattern = {
          id: patternId,
          type: detectedType,
          title,
          description,
          content: description,
          tags: entry.tags,
          confidence: entry.confidence >= 0.9 ? 'verified' : entry.confidence >= 0.7 ? 'high' : entry.confidence >= 0.4 ? 'medium' : 'low',
          confidenceScore: entry.confidence,
          source: entry.source.replace('pattern-extractor:', ''),
          occurrences: 1,
          lastUsed: entry.updatedAt,
          createdAt: entry.createdAt,
          updatedAt: entry.updatedAt,
          relatedPatterns: [],
          successCount: outcome === 'success' ? 1 : 0,
          failureCount: outcome === 'failure' ? 1 : 0,
        };

        this.patterns.set(patternId, pattern);
        loaded++;
      }
    }

    // Restore counter to avoid ID collisions
    this.extractionCounter = Math.max(this.extractionCounter, this.patterns.size);

    console.log(`[PatternExtractor] syncFromMemory: loaded ${loaded} patterns, skipped ${skipped} (${this.patterns.size} total)`);
    return loaded;
  }

  /**
   * Persist ALL in-memory patterns to the MemoryStore.
   * First deletes all existing pattern entries to avoid duplicates,
   * then inserts fresh entries with full JSON in metadata.patternJson
   * for exact reconstruction via syncFromMemory().
   *
   * Returns the number of patterns persisted.
   */
  syncToMemory(): number {
    if (!this.memoryStore) return 0;

    // Delete all existing pattern entries first to prevent duplicates
    const existing = this.memoryStore.query({ type: 'pattern', limit: 10000 });
    let deleted = 0;
    for (const e of existing) {
      if (this.memoryStore.delete(e.id)) {
        deleted++;
      }
    }

    // Re-insert all current patterns with fresh JSON
    let persisted = 0;
    for (const [id, pattern] of this.patterns) {
      const patternJson = JSON.stringify(pattern);
      this.memoryStore.store({
        type: 'pattern',
        content: `[${pattern.type}] ${pattern.title}: ${pattern.description}`,
        tags: [...pattern.tags, pattern.type],
        source: `pattern-extractor:${pattern.source}`,
        confidence: pattern.confidenceScore,
        metadata: {
          patternId: id,
          patternJson,
          fullPattern: true,
          successCount: pattern.successCount,
          failureCount: pattern.failureCount,
          occurrences: pattern.occurrences,
        },
      });
      persisted++;
    }

    console.log(`[PatternExtractor] syncToMemory: deleted ${deleted} stale, persisted ${persisted} fresh patterns`);
    return persisted;
  }

  // ===========================================================================
  // Helpers
  // ===========================================================================

  private generatePatternTitle(task: string, type: PatternType): string {
    const typePrefix = type.replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
    const shortTask = task.length > 60 ? task.slice(0, 57) + '...' : task;
    return `${typePrefix}: ${shortTask}`;
  }

  private generateDescription(input: ExtractionInput, type: PatternType): string {
    const outcomeDesc = input.outcome === 'success' ? 'Successfully applied' :
      input.outcome === 'failure' ? 'Attempted but failed' : 'Partially applied';
    return `${outcomeDesc} ${type.replace(/-/g, ' ')} pattern for: ${input.taskDescription.slice(0, 100)}`;
  }

  private summarizeOutput(output: string): string {
    if (output.length <= 500) return output;
    return output.slice(0, 497) + '...';
  }

  private calculateConfidence(input: ExtractionInput): number {
    let score = 0.5; // Base

    if (input.outcome === 'success') score += 0.3;
    else if (input.outcome === 'failure') score -= 0.2;

    if (input.duration && input.duration < 60000) score += 0.1; // Fast = confident
    if (input.tags.length > 2) score += 0.05;
    if (input.tags.length > 5) score += 0.05;

    return Math.max(0, Math.min(1, score));
  }

  private recalculateConfidence(pattern: Pattern): number {
    const totalAttempts = pattern.successCount + pattern.failureCount;
    if (totalAttempts === 0) return 0.5;

    const successRate = pattern.successCount / totalAttempts;
    const frequencyBonus = Math.min(totalAttempts * 0.05, 0.2); // Up to 0.2 bonus for frequency
    const recencyBonus = this.getRecencyBonus(pattern.lastUsed);

    return Math.max(0, Math.min(1, successRate * 0.7 + frequencyBonus + recencyBonus));
  }

  private getRecencyBonus(lastUsed: string): number {
    const daysSinceUse = (Date.now() - new Date(lastUsed).getTime()) / (24 * 60 * 60 * 1000);
    if (daysSinceUse < 1) return 0.15;
    if (daysSinceUse < 7) return 0.1;
    if (daysSinceUse < 30) return 0.05;
    return 0;
  }

  private scoreToLevel(score: number): ConfidenceLevel {
    if (score >= 0.9) return 'verified';
    if (score >= 0.7) return 'high';
    if (score >= 0.4) return 'medium';
    return 'low';
  }

  private extractTags(input: ExtractionInput): string[] {
    const tags = new Set<string>();

    // Add provided tags
    for (const tag of input.tags) tags.add(tag.toLowerCase());

    // Extract from task description
    const taskWords = input.taskDescription.toLowerCase().split(/\s+/);
    const significantWords = taskWords.filter(w =>
      w.length > 3 && !['this', 'that', 'with', 'from', 'have', 'been', 'were', 'what'].includes(w)
    );
    for (const word of significantWords.slice(0, 5)) {
      tags.add(word.replace(/[^a-z0-9]/g, ''));
    }

    return Array.from(tags).filter(Boolean);
  }

  private findSimilar(task: string, type: PatternType): Pattern | undefined {
    const taskLower = task.toLowerCase();
    const taskWords = new Set(taskLower.split(/\s+/).filter(w => w.length > 3));

    return Array.from(this.patterns.values()).find(p => {
      if (p.type !== type) return false;
      const descWords = new Set(p.description.toLowerCase().split(/\s+/));
      const overlap = [...taskWords].filter(w => descWords.has(w)).length;
      return overlap >= 3 && overlap / taskWords.size > 0.3;
    });
  }

  private getTopTags(): Array<{ tag: string; count: number }> {
    const tagCounts = new Map<string, number>();
    for (const p of this.patterns.values()) {
      for (const tag of p.tags) {
        tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1);
      }
    }
    return Array.from(tagCounts.entries())
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);
  }
}

// =============================================================================
// Factory
// =============================================================================

export function createPatternExtractor(memoryStore?: MemoryStore): PatternExtractor {
  return new PatternExtractor(memoryStore);
}
