/**
 * Embedding Lanes — one vector space per embedding model.
 *
 * The problem it solves is real: a vector index fixes its dimension on first
 * insert, so two embedding models must never share one index. Each model
 * therefore gets its own *lane* — a remote HTTP embedding endpoint ("custom")
 * and a local fallback ("local") — and every lane is queried, with the results
 * fused.
 *
 * Three details carry the value, and all three are preserved here:
 *
 *   1. **Fingerprint.** A lane's identity is a hash of (lane, url, model,
 *      dimension). If any of those change, the stored vectors are no longer in
 *      the same space as the new encoder, so the lane is rebuilt and its rows
 *      are *re-embedded* rather than silently mis-compared.
 *   2. **Backfill.** A legacy (unsuffixed) index is migrated into every lane,
 *      embedding only the ids a lane is missing — so adding a second model
 *      costs one embedding pass over docs that did not exist yet, not a
 *      re-index of everything.
 *   3. **Cross-lane query + dedupe.** Results from every lane are merged with
 *      the best score winning per id, so a document indexed in two lanes is
 *      returned once.
 *
 * A lane that cannot be built is reported as unavailable instead of being
 * registered empty — callers see an honest lane list.
 */

import { createHash } from 'node:crypto';
import { VectorIndex, type DistanceMetric } from './hnsw-lite.js';

/** Lane name for a user-configured remote embedding endpoint. */
export const LANE_CUSTOM = 'custom';
/** Lane name for the local / built-in fallback embedder. */
export const LANE_LOCAL = 'local';

/** Rows embedded per encoder call. */
export const LANE_EMBED_BATCH = 100;

// =============================================================================
// Encoder contract
// =============================================================================

/**
 * The only thing a lane needs from an embedding provider. `dimension` must be
 * known up front (it is part of the lane fingerprint) and every `encode` call
 * must return exactly that many components, or the lane rejects the batch.
 */
export interface LaneEncoder {
  readonly model: string;
  readonly url?: string;
  readonly dimension: number;
  encode(texts: string[]): Promise<number[][]>;
}

export interface LaneDocument {
  id: string;
  text: string;
  metadata?: Record<string, unknown>;
}

export interface LaneRow {
  id: string;
  score: number;
  lane: string;
  text?: string;
  metadata?: Record<string, unknown>;
}

export interface LaneStats {
  name: string;
  collection: string;
  model: string;
  url: string;
  dimension: number;
  fingerprint: string;
  count: number;
  healthy: boolean;
  failures: number;
  lastError?: string;
}

export class DimensionMismatchError extends Error {
  constructor(public readonly lane: string, public readonly expected: number, public readonly actual: number) {
    super(`Lane "${lane}" expects ${expected}-dimensional vectors but the encoder returned ${actual}`);
    this.name = 'DimensionMismatchError';
  }
}

// =============================================================================
// Naming and fingerprinting
// =============================================================================

/** Stable lane identity: hash of (lane, url, model, dimension), 16 hex chars. */
export function laneFingerprint(lane: string, url: string, model: string, dimension: number): string {
  const raw = `${lane}\n${url}\n${model}\n${dimension}`;
  return createHash('sha256').update(raw).digest('hex').slice(0, 16);
}

/** Collection (index) name for a lane: `<base>_<lane>`. */
export function laneCollectionName(baseName: string, lane: string): string {
  return `${baseName}_${lane}`;
}

/** L2-normalise a vector. Cosine search is defined on unit vectors. */
function normalize(vector: number[]): number[] {
  let sum = 0;
  for (const v of vector) sum += v * v;
  const norm = Math.sqrt(sum);
  if (!(norm > 0)) return vector.slice();
  return vector.map((v) => v / norm);
}

/**
 * Merge rows from several lanes, keeping the highest score per id and
 * preserving first-seen order for ties.
 */
export function dedupeResults(rows: LaneRow[], limit?: number): LaneRow[] {
  const best = new Map<string, LaneRow>();
  const order: string[] = [];
  for (const row of rows) {
    if (!row || !row.id) continue;
    const existing = best.get(row.id);
    if (!existing) {
      best.set(row.id, row);
      order.push(row.id);
      continue;
    }
    if (row.score > existing.score) best.set(row.id, row);
  }
  const out = order.map((id) => best.get(id)!);
  return typeof limit === 'number' && limit >= 0 ? out.slice(0, limit) : out;
}

// =============================================================================
// A single lane
// =============================================================================

export interface EmbeddingLaneOptions {
  baseName: string;
  name: string;
  encoder: LaneEncoder;
  /** Index hyper-parameters, passed through to the ANN index. */
  m?: number;
  maxConnections?: number;
  efSearch?: number;
  metric?: DistanceMetric;
  /** Tokens fed to the encoder per call. Default `LANE_EMBED_BATCH`. */
  batchSize?: number;
}

export class EmbeddingLane {
  readonly name: string;
  readonly baseName: string;
  readonly encoder: LaneEncoder;
  readonly collectionName: string;
  readonly fingerprint: string;
  readonly dimension: number;
  readonly model: string;
  readonly url: string;

  private index: VectorIndex;
  private docs = new Map<string, LaneDocument>();
  private batchSize: number;
  private failures = 0;
  private lastError?: string;
  private probed?: boolean;

  constructor(options: EmbeddingLaneOptions) {
    this.name = options.name;
    this.baseName = options.baseName;
    this.encoder = options.encoder;
    this.dimension = options.encoder.dimension;
    this.model = options.encoder.model;
    this.url = options.encoder.url ?? '';
    this.batchSize = Math.max(1, options.batchSize ?? LANE_EMBED_BATCH);
    this.fingerprint = laneFingerprint(this.name, this.url, this.model, this.dimension);
    this.collectionName = laneCollectionName(options.baseName, this.name);
    this.index = new VectorIndex(options.m ?? 4, options.maxConnections ?? 8, options.efSearch ?? 50, options.metric ?? 'cosine');
  }

  get count(): number {
    return this.docs.size;
  }

  get healthy(): boolean {
    return this.probed !== false;
  }

  has(id: string): boolean {
    return this.docs.has(id);
  }

  ids(): string[] {
    return [...this.docs.keys()];
  }

  /** The stored row for an id, without touching the encoder. */
  get(id: string): LaneDocument | undefined {
    return this.docs.get(id);
  }

  /** Every stored row — used to re-embed when the fingerprint changes. */
  exportRows(): LaneDocument[] {
    return [...this.docs.values()].map((d) => ({ ...d, ...(d.metadata ? { metadata: { ...d.metadata } } : {}) }));
  }

  /** Drop every row and reset failure accounting. */
  clear(): void {
    this.index.clear();
    this.docs.clear();
    this.failures = 0;
    this.lastError = undefined;
  }

  /**
   * Probe the encoder once: it must answer with the declared dimension. Never
   * throws — a broken lane reports `healthy: false` and a reason.
   */
  async probe(): Promise<boolean> {
    try {
      const [vector] = await this.encoder.encode(['__optimus_lane_probe__']);
      if (!vector || vector.length !== this.dimension) {
        throw new DimensionMismatchError(this.name, this.dimension, vector?.length ?? 0);
      }
      this.probed = true;
      this.lastError = undefined;
      return true;
    } catch (err) {
      this.probed = false;
      this.failures += 1;
      this.lastError = err instanceof Error ? err.message : String(err);
      return false;
    }
  }

  /** Embed a batch, enforcing the lane's declared dimension on every vector. */
  async embed(texts: string[]): Promise<number[][]> {
    try {
      const vectors = await this.encoder.encode(texts);
      if (vectors.length !== texts.length) {
        throw new Error(`Lane "${this.name}" returned ${vectors.length} vectors for ${texts.length} texts`);
      }
      for (const vector of vectors) {
        if (!vector || vector.length !== this.dimension) {
          throw new DimensionMismatchError(this.name, this.dimension, vector?.length ?? 0);
        }
      }
      this.probed = true;
      return vectors.map((v) => normalize(v));
    } catch (err) {
      this.failures += 1;
      this.lastError = err instanceof Error ? err.message : String(err);
      // A dimension mismatch means the encoder violates its own contract, so the
      // lane is unhealthy until it is rebuilt. A transient provider error does
      // not demote a lane that has already answered correctly once.
      if (err instanceof DimensionMismatchError) this.probed = false;
      throw err;
    }
  }

  /** Embed and store documents, replacing any row with the same id. */
  async add(documents: LaneDocument[]): Promise<number> {
    if (documents.length === 0) return 0;
    let written = 0;
    for (let start = 0; start < documents.length; start += this.batchSize) {
      const batch = documents.slice(start, start + this.batchSize);
      const vectors = await this.embed(batch.map((d) => d.text));
      for (let i = 0; i < batch.length; i += 1) {
        const doc = batch[i];
        this.index.add(doc.id, vectors[i], doc.metadata);
        this.docs.set(doc.id, { ...doc, ...(doc.metadata ? { metadata: { ...doc.metadata } } : {}) });
        written += 1;
      }
    }
    return written;
  }

  remove(id: string): boolean {
    this.docs.delete(id);
    return this.index.remove(id);
  }

  /** ANN search with a pre-computed query vector. */
  searchByVector(vector: number[], k: number, threshold?: number): LaneRow[] {
    if (this.count === 0 || k <= 0) return [];
    const n = Math.min(k, this.count);
    return this.index.search(vector, n, threshold).map((hit) => {
      const doc = this.docs.get(hit.id);
      return {
        id: hit.id,
        score: hit.score,
        lane: this.name,
        ...(doc ? { text: doc.text } : {}),
        ...(hit.metadata ? { metadata: hit.metadata } : {}),
      };
    });
  }

  /** Embed the query, then ANN search this lane. */
  async query(text: string, k: number, threshold?: number): Promise<LaneRow[]> {
    if (this.count === 0 || k <= 0) return [];
    const [vector] = await this.embed([text]);
    return this.searchByVector(vector, k, threshold);
  }

  stats(): LaneStats {
    return {
      name: this.name,
      collection: this.collectionName,
      model: this.model,
      url: this.url,
      dimension: this.dimension,
      fingerprint: this.fingerprint,
      count: this.count,
      healthy: this.healthy,
      failures: this.failures,
      ...(this.lastError ? { lastError: this.lastError } : {}),
    };
  }
}

// =============================================================================
// Registry — the set of lanes a store queries
// =============================================================================

/** Lane name → preference. Lower wins; remote/custom is preferred over local. */
export const LANE_PRIORITY: Record<string, number> = {
  [LANE_CUSTOM]: 0,
  [LANE_LOCAL]: 1,
};

export interface LaneRegistration {
  encoder: LaneEncoder;
  name?: string;
  /** Lower is preferred when fusing. Defaults by lane name, else 50. */
  priority?: number;
}

export interface RegistryOptions {
  baseName: string;
  m?: number;
  maxConnections?: number;
  efSearch?: number;
  metric?: DistanceMetric;
  batchSize?: number;
}

export interface LaneAvailability {
  name: string;
  available: boolean;
  reason?: string;
}

export interface IngestResult {
  added: number;
  lanes: Record<string, number>;
  errors: Array<{ lane: string; error: string }>;
}

export interface LaneQueryOptions {
  /** Candidates pulled per lane. Default 10. */
  kPerLane?: number;
  /** Final result cap after dedupe. Default 10. */
  limit?: number;
  /** Minimum similarity to keep from a lane. */
  threshold?: number;
}

export class EmbeddingLaneRegistry {
  readonly baseName: string;
  private options: RegistryOptions;
  private entries = new Map<string, { lane: EmbeddingLane; priority: number }>();
  private skipped: LaneAvailability[] = [];

  constructor(options: RegistryOptions) {
    this.baseName = options.baseName;
    this.options = options;
  }

  /** Registered lanes, in fusion preference order. */
  lanes(): EmbeddingLane[] {
    return [...this.entries.values()].sort((a, b) => a.priority - b.priority).map((e) => e.lane);
  }

  lane(name: string): EmbeddingLane | undefined {
    return this.entries.get(name)?.lane;
  }

  names(): string[] {
    return this.lanes().map((l) => l.name);
  }

  /** Lanes that were requested but could not be built, with the reason. */
  unavailable(): LaneAvailability[] {
    return this.skipped.map((s) => ({ ...s }));
  }

  /** Row count of the fullest lane — 0 when every lane is empty. */
  laneCount(): number {
    return this.lanes().reduce((max, lane) => Math.max(max, lane.count), 0);
  }

  /**
   * Register (or replace) a lane.
   *
   * When the lane already exists and its fingerprint changed — because the
   * endpoint, model or dimension changed — the existing rows are re-embedded
   * into the new space. If re-embedding fails the OLD lane is left intact and
   * the error is rethrown, so a config edit can never destroy stored vectors.
   */
  async register(registration: LaneRegistration): Promise<EmbeddingLane> {
    const name = registration.name ?? LANE_CUSTOM;
    const priority = registration.priority ?? LANE_PRIORITY[name] ?? 50;
    const existing = this.entries.get(name)?.lane;

    const next = new EmbeddingLane({
      baseName: this.baseName,
      name,
      encoder: registration.encoder,
      ...(this.options.m !== undefined ? { m: this.options.m } : {}),
      ...(this.options.maxConnections !== undefined ? { maxConnections: this.options.maxConnections } : {}),
      ...(this.options.efSearch !== undefined ? { efSearch: this.options.efSearch } : {}),
      ...(this.options.metric !== undefined ? { metric: this.options.metric } : {}),
      ...(this.options.batchSize !== undefined ? { batchSize: this.options.batchSize } : {}),
    });

    if (existing && existing.fingerprint !== next.fingerprint) {
      const preserved = existing.exportRows();
      if (preserved.length > 0) {
        await next.add(preserved); // throws ⇒ `existing` stays registered
      }
      this.skipped = this.skipped.filter((s) => s.name !== name);
      this.entries.set(name, { lane: next, priority });
      return next;
    }

    if (existing) {
      next.clear();
      const preserved = existing.exportRows();
      if (preserved.length > 0) await next.add(preserved);
    }
    this.skipped = this.skipped.filter((s) => s.name !== name);
    this.entries.set(name, { lane: next, priority });
    return next;
  }

  /**
   * Try to register a lane; on failure record it as unavailable instead of
   * throwing, so one dead provider never takes the store down.
   */
  async tryRegister(registration: LaneRegistration): Promise<LaneAvailability> {
    const name = registration.name ?? LANE_CUSTOM;
    try {
      const lane = await this.register(registration);
      const ok = await lane.probe();
      const availability: LaneAvailability = ok
        ? { name, available: true }
        : { name, available: false, ...(lane.stats().lastError ? { reason: lane.stats().lastError } : {}) };
      if (!ok) {
        this.entries.delete(name);
        this.skipped.push(availability);
      }
      return availability;
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      this.skipped.push({ name, available: false, reason });
      return { name, available: false, reason };
    }
  }

  /**
   * Embed documents into every lane.
   *
   * A lane failure is reported per lane and does not abort the others: partial
   * coverage beats no coverage, provided the caller can see which lane lagged.
   */
  async ingest(documents: LaneDocument[]): Promise<IngestResult> {
    const result: IngestResult = { added: 0, lanes: {}, errors: [] };
    for (const lane of this.lanes()) {
      try {
        const added = await lane.add(documents);
        result.lanes[lane.name] = added;
        result.added += added;
      } catch (err) {
        result.errors.push({ lane: lane.name, error: err instanceof Error ? err.message : String(err) });
      }
    }
    return result;
  }

  /**
   * Backfill a legacy index into every lane, embedding only the ids a lane is
   * missing. This is what makes adding a model cheap.
   */
  async backfill(rows: LaneDocument[]): Promise<IngestResult> {
    const result: IngestResult = { added: 0, lanes: {}, errors: [] };
    for (const lane of this.lanes()) {
      const missing = rows.filter((row) => !lane.has(row.id));
      if (missing.length === 0) {
        result.lanes[lane.name] = 0;
        continue;
      }
      try {
        const added = await lane.add(missing);
        result.lanes[lane.name] = added;
        result.added += added;
      } catch (err) {
        result.errors.push({ lane: lane.name, error: err instanceof Error ? err.message : String(err) });
      }
    }
    return result;
  }

  remove(id: string): void {
    for (const lane of this.lanes()) lane.remove(id);
  }

  clear(): void {
    for (const lane of this.lanes()) lane.clear();
  }

  /**
   * Query every non-empty lane and fuse the result sets (best score per id).
   * Lanes are queried sequentially so a slow provider cannot stampede; the
   * caller's retrieval pipeline already runs lanes concurrently when it needs
   * that.
   */
  async queryAll(text: string, options: LaneQueryOptions = {}): Promise<{ rows: LaneRow[]; byLane: Record<string, number> }> {
    const kPerLane = options.kPerLane ?? 10;
    const limit = options.limit ?? 10;
    const byLane: Record<string, number> = {};
    const collected: LaneRow[] = [];

    for (const lane of this.lanes()) {
      if (lane.count === 0) {
        byLane[lane.name] = 0;
        continue;
      }
      try {
        const rows = await lane.query(text, kPerLane, options.threshold);
        byLane[lane.name] = rows.length;
        collected.push(...rows);
      } catch {
        byLane[lane.name] = 0;
      }
    }

    return { rows: dedupeResults(collected, limit), byLane };
  }

  stats(): { baseName: string; laneCount: number; lanes: LaneStats[]; unavailable: LaneAvailability[] } {
    return {
      baseName: this.baseName,
      laneCount: this.laneCount(),
      lanes: this.lanes().map((l) => l.stats()),
      unavailable: this.unavailable(),
    };
  }
}

export function createLaneRegistry(options: RegistryOptions): EmbeddingLaneRegistry {
  return new EmbeddingLaneRegistry(options);
}
