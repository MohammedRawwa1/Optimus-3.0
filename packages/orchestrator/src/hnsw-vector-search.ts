/**
 * HNSW Vector Search — Hierarchical Navigable Small World Index
 *
 * Adapted from ruflo-main's AgentDB HNSW indexing patterns.
 * Provides efficient approximate nearest-neighbor search for agent memory
 * embeddings with ~1.9–4.7x speedup over brute-force search.
 *
 * Features:
 * - Multi-layer graph structure for logarithmic search complexity
 * - Configurable M (connections per node) and efConstruction (search breadth)
 * - Cosine similarity distance metric
 * - Dynamic insertion with hierarchical level assignment
 * - Export/import for persistence
 */

// ============================================================================
// Types
// ============================================================================

export interface HNSWVector {
  id: string;
  vector: number[];
  metadata?: Record<string, unknown>;
}

export interface HNSWSearchResult {
  id: string;
  score: number;
  metadata?: Record<string, unknown>;
}

export interface HNSWConfig {
  /** Number of bi-directional connections per node — default 16 */
  M: number;
  /** Maximum connections per node (2 * M) — default 32 */
  Mmax: number;
  /** Search breadth during construction — default 200 */
  efConstruction: number;
  /** Search breadth during query — default 50 */
  efSearch: number;
  /** Level generation multiplier (1/ln(M)) — default ~0.693 */
  mL: number;
  /** Distance metric — default 'cosine' */
  metric: 'cosine' | 'euclidean';
}

// ============================================================================
// Default Config
// ============================================================================

const DEFAULT_HNSW_CONFIG: HNSWConfig = {
  M: 16,
  Mmax: 32,
  efConstruction: 200,
  efSearch: 50,
  mL: 1 / Math.LN2,
  metric: 'cosine',
};

// ============================================================================
// HNSW Index
// ============================================================================

export class HNSWIndex {
  private config: HNSWConfig;
  private vectors: Map<string, HNSWVector> = new Map();
  private graphs: Map<number, Map<string, Set<string>>> = new Map(); // level -> node -> neighbors
  private levels: Map<string, number> = new Map(); // node -> max level
  private entryPoint: string | null = null;
  private maxLevel = 0;

  constructor(config?: Partial<HNSWConfig>) {
    this.config = { ...DEFAULT_HNSW_CONFIG, ...config };
  }

  /**
   * Insert a vector into the index with hierarchical level assignment.
   */
  insert(id: string, vector: number[], metadata?: Record<string, unknown>): void {
    this.vectors.set(id, { id, vector, metadata });
    const level = this.randomLevel();

    if (!this.entryPoint) {
      // First node: initialize all levels
      this.entryPoint = id;
      this.maxLevel = level;
      for (let lc = 0; lc <= level; lc++) {
        if (!this.graphs.has(lc)) this.graphs.set(lc, new Map());
        this.graphs.get(lc)!.set(id, new Set());
      }
    } else {
      // Insert into graph
      let currEntry = this.entryPoint;

      // Traverse from top level down to level+1
      for (let lc = this.maxLevel; lc > level; lc--) {
        const result = this.searchLayer(id, currEntry, 1, lc);
        currEntry = result[0]?.id || currEntry;
      }

      // Insert from level down to 0
      for (let lc = Math.min(level, this.maxLevel); lc >= 0; lc--) {
        const result = this.searchLayer(id, currEntry, this.config.efConstruction, lc);
        const neighbors = result.slice(0, this.config.M).map((r) => r.id);
        if (!this.graphs.has(lc)) this.graphs.set(lc, new Map());
        if (!this.graphs.get(lc)!.has(id)) {
          this.graphs.get(lc)!.set(id, new Set());
        }
        for (const neighbor of neighbors) {
          this.graphs.get(lc)!.get(id)!.add(neighbor);
          if (!this.graphs.get(lc)!.has(neighbor)) {
            this.graphs.get(lc)!.set(neighbor, new Set());
          }
          this.graphs.get(lc)!.get(neighbor)!.add(id);
          // Shrink connections if exceeding Mmax
          this.shrinkConnections(neighbor, lc);
        }
        currEntry = neighbors[0] || currEntry;
      }

      // Update entry point if new node has higher level
      if (level > this.maxLevel) {
        this.maxLevel = level;
        this.entryPoint = id;
        // Initialize graphs for new levels
        for (let lc = this.maxLevel; lc > level - 1; lc--) {
          if (!this.graphs.has(lc)) this.graphs.set(lc, new Map());
          this.graphs.get(lc)!.set(id, new Set());
        }
      }
    }

    this.levels.set(id, level);
  }

  /**
   * Search for k nearest neighbors.
   */
  search(query: number[], k: number): HNSWSearchResult[] {
    return this.searchWithVector(query, k);
  }

  /**
   * Batch insert multiple vectors.
   */
  insertBatch(vectors: Array<{ id: string; vector: number[]; metadata?: Record<string, unknown> }>): void {
    for (const v of vectors) {
      this.insert(v.id, v.vector, v.metadata);
    }
  }

  /**
   * Delete a vector from the index.
   */
  delete(id: string): boolean {
    if (!this.vectors.has(id)) return false;
    this.vectors.delete(id);
    this.levels.delete(id);

    // Remove from all graph levels
    for (const [, graph] of this.graphs) {
      graph.delete(id);
      // Also remove from neighbor sets
      for (const [, neighbors] of graph) {
        neighbors.delete(id);
      }
    }

    // Reset if no vectors left
    if (this.vectors.size === 0) {
      this.entryPoint = null;
      this.maxLevel = 0;
      this.graphs.clear();
    } else if (id === this.entryPoint) {
      // Pick new entry point
      this.entryPoint = this.vectors.keys().next().value || null;
    }

    return true;
  }

  /**
   * Get index statistics.
   */
  getStats(): { size: number; maxLevel: number; levels: number; avgConnections: number } {
    let totalConnections = 0;
    let nodeCount = 0;
    for (const [, graph] of this.graphs) {
      for (const [, neighbors] of graph) {
        totalConnections += neighbors.size;
        nodeCount++;
      }
    }
    return {
      size: this.vectors.size,
      maxLevel: this.maxLevel,
      levels: this.graphs.size,
      avgConnections: nodeCount > 0 ? totalConnections / nodeCount : 0,
    };
  }

  /**
   * Export index for persistence.
   */
  export(): {
    vectors: Array<{ id: string; vector: number[]; metadata?: Record<string, unknown> }>;
    config: HNSWConfig;
  } {
    return {
      vectors: Array.from(this.vectors.values()),
      config: { ...this.config },
    };
  }

  /**
   * Import persisted index data.
   */
  import(data: { vectors: Array<{ id: string; vector: number[]; metadata?: Record<string, unknown> }>; config?: Partial<HNSWConfig> }): void {
    this.clear();
    if (data.config) {
      this.config = { ...DEFAULT_HNSW_CONFIG, ...data.config };
    }
    for (const v of data.vectors) {
      this.insert(v.id, v.vector, v.metadata);
    }
  }

  /** Clear all data */
  clear(): void {
    this.vectors.clear();
    this.graphs.clear();
    this.levels.clear();
    this.entryPoint = null;
    this.maxLevel = 0;
  }

  // ============================================================================
  // Private
  // ============================================================================

  private randomLevel(): number {
    // Geometric distribution: level = floor(-ln(uniform(0,1)) * mL)
    const r = Math.random();
    return Math.floor(-Math.log(r) * this.config.mL);
  }

  private searchLayer(
    queryId: string | null,
    entryPointId: string,
    ef: number,
    layer: number
  ): HNSWSearchResult[] {
    const visited = new Set<string>();
    const candidates: Array<{ id: string; dist: number }> = [];
    const results: Array<{ id: string; dist: number }> = [];

    // Use a simple array as priority queue (min-heap behavior)
    const entryDist = this.distance(queryId!, entryPointId);

    candidates.push({ id: entryPointId, dist: entryDist });
    results.push({ id: entryPointId, dist: entryDist });
    visited.add(entryPointId);

    while (candidates.length > 0) {
      // Find nearest candidate
      let nearestIdx = 0;
      let nearestDist = candidates[0].dist;
      for (let i = 1; i < candidates.length; i++) {
        if (candidates[i].dist < nearestDist) {
          nearestDist = candidates[i].dist;
          nearestIdx = i;
        }
      }
      const current = candidates[nearestIdx];
      candidates.splice(nearestIdx, 1);

      // Find furthest result
      const furthestDist = results.length > 0 ? Math.max(...results.map((r) => r.dist)) : Infinity;

      if (current.dist > furthestDist) break;

      const graph = this.graphs.get(layer);
      if (!graph) continue;

      const neighbors = graph.get(current.id);
      if (!neighbors) continue;

      for (const neighbor of neighbors) {
        if (visited.has(neighbor)) continue;
        visited.add(neighbor);

      const dist = this.distance(queryId!, neighbor);

        if (results.length < ef || dist < furthestDist) {
          candidates.push({ id: neighbor, dist });
          results.push({ id: neighbor, dist });
          // Keep only ef closest
          results.sort((a, b) => a.dist - b.dist);
          if (results.length > ef) {
            results.length = ef;
          }
        }
      }
    }

    return results.map((r) => ({
      id: r.id,
      score: 1 - r.dist,
      metadata: this.vectors.get(r.id)?.metadata,
    }));
  }

  private shrinkConnections(nodeId: string, layer: number): void {
    const graph = this.graphs.get(layer);
    if (!graph) return;

    const neighbors = graph.get(nodeId);
    if (!neighbors || neighbors.size <= this.config.Mmax) return;

    // Keep only the M best-connected neighbors
    const sorted = Array.from(neighbors)
      .map((n) => ({ id: n, dist: this.distance(nodeId, n) }))
      .sort((a, b) => a.dist - b.dist);

    neighbors.clear();
    for (let i = 0; i < Math.min(this.config.M, sorted.length); i++) {
      neighbors.add(sorted[i].id);
    }
  }

  private distance(a: string, b: string): number {
    const vecA = this.vectors.get(a)?.vector;
    const vecB = this.vectors.get(b)?.vector;
    if (!vecA || !vecB) return Infinity;
    return this.computeDistance(vecA, vecB);
  }

  private computeDistance(a: number[], b: number[]): number {
    const len = Math.min(a.length, b.length);
    if (this.config.metric === 'cosine') {
      let dot = 0;
      let normA = 0;
      let normB = 0;
      for (let i = 0; i < len; i++) {
        dot += a[i] * b[i];
        normA += a[i] * a[i];
        normB += b[i] * b[i];
      }
      const denom = Math.sqrt(normA) * Math.sqrt(normB);
      return denom === 0 ? 1 : 1 - dot / denom;
    } else {
      let sum = 0;
      for (let i = 0; i < len; i++) {
        const diff = a[i] - b[i];
        sum += diff * diff;
      }
      return Math.sqrt(sum);
    }
  }

  /** Internal search entry that passes query vector explicitly */
  searchWithVector(query: number[], k: number): HNSWSearchResult[] {
    if (!this.entryPoint || this.vectors.size === 0) return [];

    let currEntry = this.entryPoint;

    // Traverse from top level down to level 1
    for (let lc = this.maxLevel; lc > 0; lc--) {
      const result = this.searchLayerWithVector(query, currEntry, 1, lc);
      currEntry = result[0]?.id || currEntry;
    }

    // Search at level 0 with efSearch breadth
    const candidates = this.searchLayerWithVector(query, currEntry, this.config.efSearch, 0);
    return candidates.slice(0, k);
  }

  private searchLayerWithVector(
    query: number[],
    entryPointId: string,
    ef: number,
    layer: number
  ): HNSWSearchResult[] {
    const visited = new Set<string>();
    const candidates: Array<{ id: string; dist: number }> = [];
    const results: Array<{ id: string; dist: number }> = [];

    const entryVec = this.vectors.get(entryPointId)?.vector;
    if (!entryVec) return [];
    const entryDist = this.computeDistance(query, entryVec);

    candidates.push({ id: entryPointId, dist: entryDist });
    results.push({ id: entryPointId, dist: entryDist });
    visited.add(entryPointId);

    while (candidates.length > 0) {
      let nearestIdx = 0;
      let nearestDist = candidates[0].dist;
      for (let i = 1; i < candidates.length; i++) {
        if (candidates[i].dist < nearestDist) {
          nearestDist = candidates[i].dist;
          nearestIdx = i;
        }
      }
      const current = candidates[nearestIdx];
      candidates.splice(nearestIdx, 1);

      const furthestDist = results.length > 0 ? Math.max(...results.map((r) => r.dist)) : Infinity;
      if (current.dist > furthestDist) break;

      const graph = this.graphs.get(layer);
      if (!graph) continue;
      const neighbors = graph.get(current.id);
      if (!neighbors) continue;

      for (const neighbor of neighbors) {
        if (visited.has(neighbor)) continue;
        visited.add(neighbor);

        const neighborVec = this.vectors.get(neighbor)?.vector;
        if (!neighborVec) continue;
        const dist = this.computeDistance(query, neighborVec);

        if (results.length < ef || dist < furthestDist) {
          candidates.push({ id: neighbor, dist });
          results.push({ id: neighbor, dist });
          results.sort((a, b) => a.dist - b.dist);
          if (results.length > ef) results.length = ef;
        }
      }
    }

    return results.map((r) => ({
      id: r.id,
      score: 1 - r.dist,
      metadata: this.vectors.get(r.id)?.metadata,
    }));
  }
}

// Factory
export function createHNSWIndex(config?: Partial<HNSWConfig>): HNSWIndex {
  return new HNSWIndex(config);
}
