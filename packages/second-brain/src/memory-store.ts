/**
 * Memory Store — Adapted from Second Brain 2.0 and ruflo-main/agentdb
 *
 * Persistent knowledge storage with categories, tags,
 * vector embeddings, and pattern recognition.
 */

import { EventBus, globalEventBus } from '@optimus/core';

export interface MemoryEntry {
  id: string;
  type: 'fact' | 'pattern' | 'insight' | 'decision' | 'reference' | 'observation';
  content: string;
  tags: string[];
  source: string;
  confidence: number;
  createdAt: string;
  updatedAt: string;
  metadata: Record<string, unknown>;
  embedding?: number[];
}

export interface MemoryQuery {
  type?: string;
  tags?: string[];
  search?: string;
  source?: string;
  minConfidence?: number;
  limit?: number;
  offset?: number;
}

export interface MemoryStats {
  totalEntries: number;
  byType: Record<string, number>;
  totalTags: number;
  averageConfidence: number;
  lastAccess: string;
}

export interface PatternMatch {
  type: string;
  entries: MemoryEntry[];
  confidence: number;
  description: string;
}

export class MemoryStore {
  private entries: Map<string, MemoryEntry> = new Map();
  private tagIndex: Map<string, Set<string>> = new Map(); // tag -> entry IDs

  /**
   * Store a memory entry
   */
  store(entry: Omit<MemoryEntry, 'id' | 'createdAt' | 'updatedAt'>): MemoryEntry {
    const id = `mem-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    const now = new Date().toISOString();

    const fullEntry: MemoryEntry = {
      ...entry,
      id,
      createdAt: now,
      updatedAt: now,
    };

    this.entries.set(id, fullEntry);

    // Index tags
    for (const tag of entry.tags) {
      if (!this.tagIndex.has(tag)) {
        this.tagIndex.set(tag, new Set());
      }
      this.tagIndex.get(tag)!.add(id);
    }

    // Index entities for knowledge graph
    this.indexEntities(fullEntry);

    globalEventBus.emit(
      EventBus.createEvent('brain:memory-stored', 'memory-store', {
        entryId: id,
        type: entry.type,
        tags: entry.tags,
      })
    );

    return fullEntry;
  }

  /**
   * Retrieve a memory entry by ID
   */
  get(id: string): MemoryEntry | undefined {
    return this.entries.get(id);
  }

  /**
   * Update a memory entry
   */
  update(id: string, updates: Partial<Omit<MemoryEntry, 'id' | 'createdAt'>>): MemoryEntry | undefined {
    const entry = this.entries.get(id);
    if (!entry) return undefined;

    const updated: MemoryEntry = {
      ...entry,
      ...updates,
      id: entry.id,
      createdAt: entry.createdAt,
      updatedAt: new Date().toISOString(),
    };

    this.entries.set(id, updated);

    globalEventBus.emit(
      EventBus.createEvent('brain:memory-stored', 'memory-store', {
        entryId: id,
        type: updated.type,
        action: 'updated',
      })
    );

    return updated;
  }

  /**
   * Delete a memory entry
   */
  delete(id: string): boolean {
    const entry = this.entries.get(id);
    if (entry) {
      for (const tag of entry.tags) {
        this.tagIndex.get(tag)?.delete(id);
      }
    }
    return this.entries.delete(id);
  }

  /**
   * Query memory entries
   */
  query(query: MemoryQuery): MemoryEntry[] {
    let results = Array.from(this.entries.values());

    if (query.type) {
      results = results.filter((e) => e.type === query.type);
    }
    if (query.tags && query.tags.length > 0) {
      results = results.filter((e) =>
        query.tags!.some((t) => e.tags.includes(t))
      );
    }
    if (query.source) {
      results = results.filter((e) => e.source === query.source);
    }
    if (query.minConfidence !== undefined) {
      results = results.filter((e) => e.confidence >= query.minConfidence!);
    }
    if (query.search) {
      const q = query.search.toLowerCase();
      results = results.filter(
        (e) =>
          e.content.toLowerCase().includes(q) ||
          e.tags.some((t) => t.toLowerCase().includes(q))
      );
    }

    // Sort by confidence descending, then by date descending
    results.sort((a, b) => {
      if (a.confidence !== b.confidence) return b.confidence - a.confidence;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });

    if (query.limit) {
      results = results.slice(0, query.limit);
    }
    if (query.offset) {
      results = results.slice(query.offset);
    }

    if (results.length > 0) {
      globalEventBus.emit(
        EventBus.createEvent('brain:memory-retrieved', 'memory-store', {
          query: query.search || query.type || '(tag query)',
          resultCount: results.length,
        })
      );
    }

    return results;
  }

  /**
   * Search by tags
   */
  searchByTags(tags: string[]): MemoryEntry[] {
    const ids = new Set<string>();
    for (const tag of tags) {
      const tagged = this.tagIndex.get(tag);
      if (tagged) {
        for (const id of tagged) {
          ids.add(id);
        }
      }
    }
    const results = Array.from(ids)
      .map((id) => this.entries.get(id))
      .filter((e): e is MemoryEntry => e !== undefined);

    globalEventBus.emit(
      EventBus.createEvent('brain:memory-retrieved', 'memory-store', {
        tags,
        resultCount: results.length,
        mode: 'tag-search',
      })
    );

    return results;
  }

  /**
   * Track relationships between entities across memories
   */
  private entityIndex: Map<string, Map<string, Set<string>>> = new Map(); // entity -> relation -> related entities

  /**
   * Extract and index entities from a memory entry
   */
  private indexEntities(entry: MemoryEntry): void {
    // Extract potential entities from tags and content
    const entities = new Set<string>();
    for (const tag of entry.tags) {
      entities.add(tag);
    }
    // Extract capitalized multi-word phrases as entities
    const matches = entry.content.match(/[A-Z][a-z]+(?:\s+[A-Z][a-z]+)*/g);
    if (matches) {
      for (const match of matches) {
        if (match.split(' ').length <= 4) {
          entities.add(match.toLowerCase());
        }
      }
    }

    // Build relationships between entities that co-occur in the same entry
    const entityList = Array.from(entities);
    for (let i = 0; i < entityList.length; i++) {
      for (let j = i + 1; j < entityList.length; j++) {
        const a = entityList[i];
        const b = entityList[j];

        if (!this.entityIndex.has(a)) this.entityIndex.set(a, new Map());
        if (!this.entityIndex.has(b)) this.entityIndex.set(b, new Map());

        const relA = this.entityIndex.get(a)!;
        const relB = this.entityIndex.get(b)!;

        if (!relA.has('co-occurs-with')) relA.set('co-occurs-with', new Set());
        if (!relB.has('co-occurs-with')) relB.set('co-occurs-with', new Set());

        relA.get('co-occurs-with')!.add(b);
        relB.get('co-occurs-with')!.add(a);
      }
    }
  }

  /**
   * Query entities and their relationships (direct connections)
   */
  getEntityRelations(entity: string): Map<string, Set<string>> {
    if (!this.entityIndex.has(entity.toLowerCase())) {
      return new Map();
    }
    return this.entityIndex.get(entity.toLowerCase())!;
  }

  /**
   * Find related entities through the knowledge graph
   */
  findRelatedEntities(entity: string, relation?: string): string[] {
    const entityLower = entity.toLowerCase();
    const relationships = this.entityIndex.get(entityLower);
    if (!relationships) return [];

    const related = new Set<string>();
    for (const [rel, entities] of relationships) {
      if (!relation || rel === relation) {
        for (const e of entities) {
          related.add(e);
        }
      }
    }
    return Array.from(related);
  }

  /**
   * Consolidate old, low-confidence entries into summaries
   */
  consolidate(olderThanDays = 7, minConfidence = 0.3): MemoryEntry[] {
    const now = Date.now();
    const threshold = now - olderThanDays * 24 * 60 * 60 * 1000;

    // Find old, low-confidence entries grouped by tag
    const oldEntries = Array.from(this.entries.values()).filter((e) => {
      const entryTime = new Date(e.createdAt).getTime();
      return entryTime < threshold && e.confidence < minConfidence;
    });

    if (oldEntries.length < 3) return [];

    // Group by tag clusters
    const grouped = new Map<string, MemoryEntry[]>();
    for (const entry of oldEntries) {
      const key = entry.tags.sort().join('::') || 'uncategorized';
      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key)!.push(entry);
    }

    const consolidated: MemoryEntry[] = [];
    for (const [, group] of grouped) {
      if (group.length < 3) continue;

      // Create a summary entry
      const tags = [...new Set(group.flatMap((e) => e.tags))];
      const sources = [...new Set(group.map((e) => e.source))];
      const avgConfidence = group.reduce((acc, e) => acc + e.confidence, 0) / group.length;

      const summary = this.store({
        type: 'insight',
        content: `Consolidated summary of ${group.length} entries [${tags.join(', ')}]: ${group.map(e => e.content.slice(0, 100)).join('; ')}`,
        tags: [...tags, 'consolidated'],
        source: 'auto-consolidation',
        confidence: Math.min(avgConfidence + 0.2, 1.0),
        metadata: {
          consolidatedEntries: group.map((e) => e.id),
          originalCount: group.length,
          sources,
        },
      });

      // Delete old entries
      for (const entry of group) {
        this.delete(entry.id);
      }

      consolidated.push(summary);
    }

    return consolidated;
  }

  /**
   * Get the number of patterns detected (from last detection, or 0)
   */
  private lastPatternCount = 0;

  get patternCount(): number {
    return this.lastPatternCount;
  }

  /**
   * Detect patterns across memory entries
   */
  detectPatterns(): PatternMatch[] {
    const patterns: PatternMatch[] = [];
    const entries = Array.from(this.entries.values());
    if (entries.length < 2) return patterns;

    // Pattern 1: Co-occurring tags
    const tagCooccurrence = new Map<string, Map<string, number>>();
    for (const entry of entries) {
      for (const tag of entry.tags) {
        if (!tagCooccurrence.has(tag)) tagCooccurrence.set(tag, new Map());
        for (const otherTag of entry.tags) {
          if (tag !== otherTag) {
            const counts = tagCooccurrence.get(tag)!;
            counts.set(otherTag, (counts.get(otherTag) || 0) + 1);
          }
        }
      }
    }

    // Find strongly correlated tag pairs
    for (const [tag, related] of tagCooccurrence) {
      for (const [relatedTag, count] of related) {
        if (count >= 2) {
          const matchingEntries = entries.filter(
            (e) => e.tags.includes(tag) && e.tags.includes(relatedTag)
          );
          patterns.push({
            type: 'tag-cooccurrence',
            entries: matchingEntries,
            confidence: Math.min(count / entries.length, 1),
            description: `Entries tagged with "${tag}" often also tagged with "${relatedTag}" (${count}x)`,
          });
        }
      }
    }

    // Pattern 2: High-confidence decision clusters
    const decisions = entries.filter((e) => e.type === 'decision' && e.confidence > 0.8);
    if (decisions.length >= 2) {
      patterns.push({
        type: 'high-confidence-decisions',
        entries: decisions,
        confidence: 0.9,
        description: `Cluster of ${decisions.length} high-confidence decisions`,
      });
    }

    this.lastPatternCount = patterns.length;

    if (patterns.length > 0) {
      globalEventBus.emit(
        EventBus.createEvent('brain:pattern-detected', 'memory-store', {
          patternCount: patterns.length,
          patterns: patterns.map(p => ({ type: p.type, confidence: p.confidence })),
        })
      );
    }

    return patterns;
  }

  /**
   * Get memory statistics
   */
  getStats(): MemoryStats {
    const entries = Array.from(this.entries.values());
    const byType: Record<string, number> = {};

    for (const entry of entries) {
      byType[entry.type] = (byType[entry.type] ?? 0) + 1;
    }

    return {
      totalEntries: entries.length,
      byType,
      totalTags: this.tagIndex.size,
      averageConfidence:
        entries.reduce((acc, e) => acc + e.confidence, 0) / (entries.length || 1),
      lastAccess: new Date().toISOString(),
    };
  }

  /**
   * Clear all entries
   */
  clear(): void {
    this.entries.clear();
    this.tagIndex.clear();
  }
}

export function createMemoryStore(): MemoryStore {
  return new MemoryStore();
}
