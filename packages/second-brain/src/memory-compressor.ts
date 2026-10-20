/**
 * Memory Compressor — Adapted from claude-mem memory compression system
 *
 * Compresses and consolidates memory entries to prevent context overflow,
 * with session persistence and intelligent summarization.
 */

import { EventBus, globalEventBus, MemoryCompressionConfig, CompressionResult, DEFAULT_MEMORY_CONFIG } from '@optimus/core';
import type { MemoryEntry } from './memory-store.js';

export interface CompressionRule {
  name: string;
  condition: (entry: MemoryEntry) => boolean;
  priority: number;
}

export class MemoryCompressor {
  private config: MemoryCompressionConfig;
  private rules: CompressionRule[] = [];
  private compressionHistory: CompressionResult[] = [];

  constructor(config: Partial<MemoryCompressionConfig> = {}) {
    this.config = { ...DEFAULT_MEMORY_CONFIG, ...config };
    this.registerDefaultRules();
  }

  /**
   * Register default compression rules
   */
  private registerDefaultRules(): void {
    this.addRule({
      name: 'low-confidence',
      condition: (entry) => entry.confidence < this.config.minConfidenceForRetention,
      priority: 1,
    });

    this.addRule({
      name: 'old-observations',
      condition: (entry) => {
        if (entry.type !== 'observation') return false;
        const age = Date.now() - new Date(entry.createdAt).getTime();
        return age > this.config.compressThresholdDays * 24 * 60 * 60 * 1000;
      },
      priority: 2,
    });

    this.addRule({
      name: 'duplicate-patterns',
      condition: (entry) => {
        if (entry.type !== 'pattern') return false;
        return entry.confidence < 0.5;
      },
      priority: 3,
    });
  }

  /**
   * Add a custom compression rule
   */
  addRule(rule: CompressionRule): void {
    this.rules.push(rule);
    this.rules.sort((a, b) => a.priority - b.priority);
  }

  /**
   * Compress a set of memory entries
   */
  compress(entries: MemoryEntry[]): { kept: MemoryEntry[]; removed: string[]; summaries: MemoryEntry[] } {
    if (entries.length < this.config.maxEntriesBeforeCompress) {
      return { kept: entries, removed: [], summaries: [] };
    }

    const candidates = this.findCompressionCandidates(entries);

    if (candidates.length < 3) {
      return { kept: entries, removed: [], summaries: [] };
    }

    // Group candidates by tag similarity for summarization
    const groups = this.groupByTags(candidates);
    const removed: string[] = [];
    const summaries: MemoryEntry[] = [];

    for (const group of groups) {
      if (group.length < 2) {
        // Small groups stay as-is — handled by filter below
        continue;
      }

      const summary = this.createSummary(group, entries.find(e => group.some(g => g.id === e.id)));
      summaries.push(summary);

      for (const entry of group) {
        removed.push(entry.id);
      }
    }

    const kept = entries.filter(e => !removed.includes(e.id));

    const result: CompressionResult = {
      originalCount: entries.length,
      compressedCount: kept.length + summaries.length,
      compressionRatio: 1 - (kept.length + summaries.length) / entries.length,
      summariesCreated: summaries.map(s => s.id),
      entriesRemoved: removed,
      timestamp: new Date().toISOString(),
    };

    this.compressionHistory.push(result);

    globalEventBus.emit(
      EventBus.createEvent('memory:compressed', 'memory-compressor', {
        originalCount: result.originalCount,
        compressedCount: result.compressedCount,
        compressionRatio: result.compressionRatio,
        summariesCreated: summaries.length,
      })
    );

    return { kept, removed, summaries };
  }

  /**
   * Find entries eligible for compression
   */
  private findCompressionCandidates(entries: MemoryEntry[]): MemoryEntry[] {
    const candidates: MemoryEntry[] = [];
    const applied = new Set<string>();

    for (const rule of this.rules) {
      for (const entry of entries) {
        if (applied.has(entry.id)) continue;
        if (rule.condition(entry)) {
          candidates.push(entry);
          applied.add(entry.id);
        }
      }
    }

    return candidates;
  }

  /**
   * Group entries by tag similarity
   */
  private groupByTags(entries: MemoryEntry[]): MemoryEntry[][] {
    const groups: MemoryEntry[][] = [];
    const assigned = new Set<string>();

    for (const entry of entries) {
      if (assigned.has(entry.id)) continue;

      const group: MemoryEntry[] = [entry];
      assigned.add(entry.id);

      for (const other of entries) {
        if (assigned.has(other.id)) continue;

        const sharedTags = entry.tags.filter(t => other.tags.includes(t));
        if (sharedTags.length > 0) {
          group.push(other);
          assigned.add(other.id);
        }
      }

      groups.push(group);
    }

    return groups;
  }

  /**
   * Create a summary entry from a group of entries
   */
  private createSummary(group: MemoryEntry[], reference?: MemoryEntry): MemoryEntry {
    const allTags = [...new Set(group.flatMap(e => e.tags))];
    const avgConfidence = group.reduce((acc, e) => acc + e.confidence, 0) / group.length;
    const topContent = group
      .sort((a, b) => b.confidence - a.confidence)
      .slice(0, 3)
      .map(e => e.content.slice(0, 200))
      .join('\n---\n');

    return {
      id: `summary-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      type: 'insight',
      content: `Compressed summary of ${group.length} related entries:\n${topContent}`,
      tags: [...allTags, 'compressed'],
      source: 'memory-compressor',
      confidence: Math.min(avgConfidence + 0.1, 1.0),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      metadata: {
        compressed: true,
        originalEntryIds: group.map(e => e.id),
        originalCount: group.length,
        sources: [...new Set(group.map(e => e.source))],
      },
    };
  }

  /**
   * Get compression stats
   */
  getStats(): { totalCompressions: number; averageRatio: number; config: MemoryCompressionConfig } {
    const ratios = this.compressionHistory.map(r => r.compressionRatio);
    const averageRatio = ratios.length > 0
      ? ratios.reduce((a, b) => a + b, 0) / ratios.length
      : 0;

    return {
      totalCompressions: this.compressionHistory.length,
      averageRatio,
      config: { ...this.config },
    };
  }

  /**
   * Update compression config
   */
  updateConfig(config: Partial<MemoryCompressionConfig>): void {
    this.config = { ...this.config, ...config };
  }
}

export function createMemoryCompressor(config?: Partial<MemoryCompressionConfig>): MemoryCompressor {
  return new MemoryCompressor(config);
}
