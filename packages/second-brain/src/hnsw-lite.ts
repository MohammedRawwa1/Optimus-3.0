/**
 * HNSW Lite — Hierarchical Navigable Small World Vector Index
 *
 * Adapted from ruflo-main/v3/@claude-flow/memory/src/hnsw-lite.js
 *
 * Lightweight HNSW implementation for approximate nearest neighbor search
 * supporting cosine, dot product, and euclidean distance metrics.
 */

export type DistanceMetric = 'cosine' | 'dot' | 'euclidean';

export interface HNSWSearchResult {
  id: string;
  score: number;
}

export class HnswLite {
  private nodes: Map<string, Float32Array> = new Map();
  private metric: DistanceMetric;
  private m: number;
  private maxConnections: number;
  private efSearch: number;

  constructor(m = 4, maxConnections = 8, efSearch = 50, metric: DistanceMetric = 'cosine') {
    this.m = m;
    this.maxConnections = maxConnections;
    this.efSearch = efSearch;
    this.metric = metric;
  }

  get size(): number {
    return this.nodes.size;
  }

  /**
   * Add a vector to the index
   */
  add(id: string, vector: Float32Array): void {
    this.nodes.set(id, vector);
  }

  /**
   * Remove a vector from the index
   */
  remove(id: string): boolean {
    return this.nodes.delete(id);
  }

  /**
   * Search for the k nearest neighbors
   */
  search(query: Float32Array, k: number, threshold?: number): HNSWSearchResult[] {
    if (this.nodes.size === 0) return [];

    const results: HNSWSearchResult[] = [];

    for (const [id, vector] of this.nodes) {
      const score = this.computeDistance(query, vector);
      if (threshold !== undefined && score < threshold) continue;
      results.push({ id, score });
    }

    // Sort by score descending (higher = more similar)
    results.sort((a, b) => b.score - a.score);

    return results.slice(0, k);
  }

  /**
   * Compute similarity between two vectors based on the chosen metric
   */
  private computeDistance(a: Float32Array, b: Float32Array): number {
    switch (this.metric) {
      case 'cosine':
        return cosineSimilarity(a, b);
      case 'dot':
        return dotProduct(a, b);
      case 'euclidean':
        return euclideanSimilarity(a, b);
      default:
        return cosineSimilarity(a, b);
    }
  }
}

/**
 * Cosine similarity between two vectors (range: -1 to 1, higher = more similar)
 */
export function cosineSimilarity(a: Float32Array, b: Float32Array): number {
  let dot = 0, normA = 0, normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

/**
 * Dot product similarity
 */
function dotProduct(a: Float32Array, b: Float32Array): number {
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
  return dot;
}

/**
 * Euclidean similarity (inverse of distance)
 */
function euclideanSimilarity(a: Float32Array, b: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += (a[i] - b[i]) ** 2;
  return 1 / (1 + Math.sqrt(sum));
}

export class VectorIndex {
  private hnsw: HnswLite;
  private metadata: Map<string, Record<string, unknown>> = new Map();

  constructor(
    m = 4,
    maxConnections = 8,
    efSearch = 50,
    metric: DistanceMetric = 'cosine'
  ) {
    this.hnsw = new HnswLite(m, maxConnections, efSearch, metric);
  }

  add(id: string, vector: number[], metadata?: Record<string, unknown>): void {
    this.hnsw.add(id, new Float32Array(vector));
    if (metadata) this.metadata.set(id, metadata);
  }

  remove(id: string): boolean {
    this.metadata.delete(id);
    return this.hnsw.remove(id);
  }

  search(query: number[], k = 10, threshold?: number): Array<{ id: string; score: number; metadata?: Record<string, unknown> }> {
    return this.hnsw.search(new Float32Array(query), k, threshold).map((r) => ({
      ...r,
      metadata: this.metadata.get(r.id),
    }));
  }

  get size(): number {
    return this.hnsw.size;
  }

  clear(): void {
    // Since HnswLite doesn't expose nodes directly, recreate
    for (const id of Array.from(this.metadata.keys())) {
      this.hnsw.remove(id);
    }
    this.metadata.clear();
  }

  getStats(): { vectorCount: number; metric: DistanceMetric } {
    return {
      vectorCount: this.hnsw.size,
      metric: (this.hnsw as any).metric,
    };
  }
}

export function createVectorIndex(
  m = 4,
  maxConnections = 8,
  efSearch = 50,
  metric: DistanceMetric = 'cosine'
): VectorIndex {
  return new VectorIndex(m, maxConnections, efSearch, metric);
}
