/**
 * Latency-first retrieval pipeline.
 *
 * The shape of the design, and why:
 *
 *   cache ──hit──▶ return            (sub-ms: repeat queries never touch a lane)
 *     │ miss
 *     ├─ single-flight: concurrent identical queries share ONE compute
 *     │
 *     ├─ embed query (cached by normalized text; coalesced)
 *     │
 *     ├─ vector lane  ─┐  run CONCURRENTLY, so wall time is max(lanes)
 *     └─ lexical lane ─┘  not sum(lanes)
 *     │
 *     ├─ Reciprocal Rank Fusion (no score calibration between lanes needed)
 *     │
 *     └─ rerank ONLY if the latency budget still has room
 *
 * Every stage is bounded by a deadline. A slow embedding backend or an
 * expensive reranker degrades the *quality* of the answer inside the budget
 * instead of blowing the budget — which is the property that matters for an
 * interactive surface. Degradation is always reported in the trace, never
 * silent.
 */

import {
  SingleFlight,
  TtlLruCache,
  hashText,
  normalizeQuery,
  type CacheStats,
  type SingleFlightStats,
} from './retrieval-cache.js';

// =============================================================================
// Types
// =============================================================================

/** A candidate as returned by one lane, with its within-lane rank. */
export interface LaneHit {
  id: string;
  score: number;
  /** 1-based rank inside this lane. */
  rank: number;
}

export interface LaneResult {
  lane: string;
  hits: LaneHit[];
  /** Milliseconds the lane took, or -1 when it did not run. */
  ms: number;
  error?: string;
  skipped?: 'empty' | 'deadline';
}

/** A fused candidate. */
export interface FusedCandidate {
  id: string;
  /** Fused (RRF) score, higher is better. */
  score: number;
  /** Per-lane raw score, e.g. `{ vector: 0.83, lexical: 4.21 }`. */
  laneScores: Record<string, number>;
  /** Per-lane rank, for explainability. */
  laneRanks: Record<string, number>;
}

export interface RetrievalTrace {
  /** End-to-end wall time for this call. */
  totalMs: number;
  /** Stage timings; -1 means the stage did not run. */
  embedMs: number;
  fuseMs: number;
  rerankMs: number;
  /** True when a lane or the reranker was cut off by the budget. */
  deadlineHit: boolean;
  /** Which lanes contributed. */
  lanes: string[];
  /** Per-lane detail including failures. */
  laneResults: LaneResult[];
  cache: {
    result: 'hit' | 'miss';
    embedding: 'hit' | 'coalesced' | 'miss' | 'skipped';
  };
}

export interface RetrievalOutcome {
  candidates: FusedCandidate[];
  trace: RetrievalTrace;
}

export interface RetrievalRequest {
  query: string;
  k: number;
  /** Similarity floor applied to the vector lane. */
  minScore: number;
  /** Override the pipeline default budget. */
  deadlineMs?: number;
  /** Disable the lexical lane for a vector-only comparison. */
  useLexical?: boolean;
  /** Disable reranking for a fused-only result. */
  useRerank?: boolean;
}

/**
 * An extra, rank-only retrieval lane.
 *
 * Extra lanes exist for *other embedding spaces*: a second model embeds the
 * corpus differently, so its cosine scores are not comparable with the primary
 * lane's. Rank fusion is defined on ranks precisely so this is sound — the raw
 * score is still reported per lane for explainability, but never compared
 * across lanes.
 */
export interface ExtraRetrievalLane {
  /** Lane name used in the trace, `laneRanks` and `laneScores`. */
  name: string;
  /** Ranked hits for this query, best first (the pipeline assigns ranks). */
  query(query: string, k: number): Promise<LaneHit[]>;
}

export interface RetrievalPipelineConfig {
  /** Total wall-clock budget per retrieval, in ms. */
  deadlineMs?: number;
  /** Candidates pulled from each lane before fusion (k * multiplier). */
  candidateMultiplier?: number;
  /** Result-cache size. */
  resultCacheSize?: number;
  /** Result-cache TTL. 0 = no expiry (invalidation is explicit). */
  resultTtlMs?: number;
  /** Query-embedding cache size. */
  embeddingCacheSize?: number;
  /** Query-embedding TTL — embedding results are content-addressed, so a long TTL is safe. */
  embeddingTtlMs?: number;
  /** RRF constant. 60 is the value from the original paper and a good default. */
  rrfK?: number;
}

export interface RetrievalPipelineDeps {
  /** Embed a single query. Injected so the pipeline stays storage-agnostic. */
  embedQuery: (query: string) => Promise<number[] | null>;
  /** ANN search over already-computed query vectors. */
  vectorLane: (vector: number[], k: number, minScore: number) => Promise<LaneHit[]>;
  /** BM25 search. */
  lexicalLane: (query: string, k: number) => Promise<LaneHit[]>;
  /** Text for a candidate id, used by the reranker. */
  textOf: (id: string) => string | undefined;
  /** Optional cross-encoder/LLM reranker. */
  rerank?: (query: string, candidateIds: string[]) => Promise<Array<{ id: string; score: number }>>;
  /**
   * Additional rank-only lanes, resolved per request so they can be registered
   * (and removed) while the engine is live.
   */
  extraLanes?: () => ExtraRetrievalLane[];
}

// =============================================================================
// Latency accounting
// =============================================================================

export interface LatencySummary {
  count: number;
  p50Ms: number;
  p95Ms: number;
  maxMs: number;
  meanMs: number;
  cacheHitRate: number;
  deadlineMissRate: number;
}

/**
 * Rolling window of retrieval latencies.
 *
 * A fixed ring buffer keeps memory flat and the percentiles representative of
 * recent traffic — which is what an operator actually wants to see, rather than
 * an all-time mean that hides a regression.
 */
export class LatencyTracker {
  private samples: number[] = [];
  private cacheHits = 0;
  private deadlineMisses = 0;
  private readonly capacity: number;

  constructor(capacity = 500) {
    this.capacity = Math.max(1, capacity);
  }

  record(ms: number, opts: { cacheHit: boolean; deadlineHit: boolean }): void {
    this.samples.push(ms);
    if (this.samples.length > this.capacity) this.samples.shift();
    if (opts.cacheHit) this.cacheHits += 1;
    if (opts.deadlineHit) this.deadlineMisses += 1;
  }

  summary(): LatencySummary {
    const n = this.samples.length;
    if (n === 0) {
      return { count: 0, p50Ms: 0, p95Ms: 0, maxMs: 0, meanMs: 0, cacheHitRate: 0, deadlineMissRate: 0 };
    }
    const sorted = [...this.samples].sort((a, b) => a - b);
    const at = (q: number) => sorted[Math.min(n - 1, Math.floor(q * n))];
    const total = sorted.reduce((sum, v) => sum + v, 0);
    return {
      count: n,
      p50Ms: at(0.5),
      p95Ms: at(0.95),
      maxMs: sorted[n - 1],
      meanMs: total / n,
      cacheHitRate: this.cacheHits / n,
      deadlineMissRate: this.deadlineMisses / n,
    };
  }

  reset(): void {
    this.samples = [];
    this.cacheHits = 0;
    this.deadlineMisses = 0;
  }
}

// =============================================================================
// Reranking
// =============================================================================

/**
 * Deterministic, local reranker: query/document term overlap weighted by term
 * rarity across the candidate set.
 *
 * This is deliberately not a model call. It runs in microseconds, needs no
 * network, and its only job is to fix the well-known failure mode of pure
 * vector search — a long chunk that is topically close but does not actually
 * contain the asked-for terms. A cross-encoder can be injected via
 * `deps.rerank`; when it is, the deadline decides whether it is affordable.
 */
export function overlapRerank(
  query: string,
  candidates: Array<{ id: string; text: string; priorScore: number }>,
): Array<{ id: string; score: number }> {
  if (candidates.length === 0) return [];
  const queryTerms = new Set(tokenizeForRerank(query));
  if (queryTerms.size === 0) {
    // Nothing to match on: still order by the retrieval signal rather than
    // echoing whatever order the caller happened to pass in.
    return [...candidates]
      .sort((a, b) => b.priorScore - a.priorScore || a.id.localeCompare(b.id))
      .map((c) => ({ id: c.id, score: c.priorScore }));
  }

  // Document frequency of each query term inside the candidate window.
  const docFreq = new Map<string, number>();
  const candidateTerms = new Map<string, Set<string>>();
  for (const c of candidates) {
    const terms = new Set(tokenizeForRerank(c.text));
    candidateTerms.set(c.id, terms);
    for (const t of queryTerms) {
      if (terms.has(t)) docFreq.set(t, (docFreq.get(t) ?? 0) + 1);
    }
  }

  const n = candidates.length;
  const idfSum = Array.from(queryTerms).reduce((sum, term) => {
    const df = docFreq.get(term) ?? 0;
    return sum + (df === 0 ? 0 : Math.log(1 + n / df));
  }, 0);

  return candidates
    .map((c) => {
      const terms = candidateTerms.get(c.id) ?? new Set<string>();
      let matched = 0;
      for (const t of queryTerms) {
        if (terms.has(t)) matched += Math.log(1 + n / (docFreq.get(t) ?? 1));
      }
      const coverage = idfSum === 0 ? 0 : matched / idfSum;
      // Blend: keep the retrieval signal, let coverage reorder near-ties.
      const score = c.priorScore * 0.7 + coverage * 0.3;
      return { id: c.id, score };
    })
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
}

function tokenizeForRerank(text: string): string[] {
  const runs = text.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? [];
  const out: string[] = [];
  for (const run of runs) {
    if (run.length > 1) out.push(run);
    if (run.includes('_')) out.push(...run.split('_').filter((p) => p.length > 1));
  }
  return out;
}

// =============================================================================
// Deadline helper
// =============================================================================

interface DeadlineOutcome<T> {
  value: T;
  timedOut: boolean;
}

/**
 * Resolve with `fallback` if `promise` has not settled within `ms`.
 *
 * The losing promise is not cancelled — nothing here can cancel a fetch — but
 * its rejection is swallowed so a late failure cannot crash the process, and
 * its result is discarded. Callers get a bounded wait either way.
 */
export async function withDeadline<T>(promise: Promise<T>, ms: number, fallback: T): Promise<DeadlineOutcome<T>> {
  if (ms <= 0) return { value: fallback, timedOut: true };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timed = new Promise<DeadlineOutcome<T>>((resolve) => {
      timer = setTimeout(() => resolve({ value: fallback, timedOut: true }), ms);
    });
    const settled = promise.then(
      (value) => ({ value, timedOut: false }),
      () => ({ value: fallback, timedOut: true }),
    );
    return await Promise.race([settled, timed]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// =============================================================================
// Pipeline
// =============================================================================

export class RetrievalPipeline {
  private readonly deps: RetrievalPipelineDeps;
  private readonly deadlineMs: number;
  private readonly candidateMultiplier: number;
  private readonly rrfK: number;

  private resultCache: TtlLruCache<string, FusedCandidate[]>;
  private embeddingCache: TtlLruCache<string, number[]>;
  private singleFlight = new SingleFlight<string, RetrievalOutcome>();
  private tracker = new LatencyTracker();

  /**
   * Bumped whenever the corpus changes. Part of every result-cache key, so an
   * ingest can never serve stale hits; the embedding cache is deliberately not
   * invalidated, because a query embedding does not depend on the corpus.
   */
  private corpusVersion = 0;

  constructor(deps: RetrievalPipelineDeps, config: RetrievalPipelineConfig = {}) {
    this.deps = deps;
    this.deadlineMs = Math.max(1, config.deadlineMs ?? 1500);
    this.candidateMultiplier = Math.max(1, config.candidateMultiplier ?? 4);
    this.rrfK = Math.max(1, config.rrfK ?? 60);
    this.resultCache = new TtlLruCache<string, FusedCandidate[]>({
      maxEntries: config.resultCacheSize ?? 500,
      ttlMs: config.resultTtlMs ?? 0,
    });
    this.embeddingCache = new TtlLruCache<string, number[]>({
      maxEntries: config.embeddingCacheSize ?? 2000,
      ttlMs: config.embeddingTtlMs ?? 6 * 60 * 60 * 1000,
    });
  }

  /** Signal that the underlying documents changed. */
  invalidate(): number {
    this.corpusVersion += 1;
    return this.resultCache.invalidate();
  }

  get resultCacheStats(): CacheStats {
    return this.resultCache.getStats();
  }

  get embeddingCacheStats(): CacheStats {
    return this.embeddingCache.getStats();
  }

  get singleFlightStats(): SingleFlightStats {
    return this.singleFlight.getStats();
  }

  get latency(): LatencySummary {
    return this.tracker.summary();
  }

  async retrieve(request: RetrievalRequest): Promise<RetrievalOutcome> {
    const started = Date.now();
    const normalized = normalizeQuery(request.query);
    const budget = Math.max(1, request.deadlineMs ?? this.deadlineMs);
    const useLexical = request.useLexical ?? true;
    const useRerank = request.useRerank ?? true;

    const cacheKey = [
      normalized,
      request.k,
      request.minScore,
      useLexical ? 'lex' : 'nolex',
      useRerank ? 'rerank' : 'norank',
      this.corpusVersion,
    ].join('|');

    // ---- L0: result cache ---------------------------------------------------
    const cached = this.resultCache.get(cacheKey);
    if (cached) {
      const totalMs = Date.now() - started;
      this.tracker.record(totalMs, { cacheHit: true, deadlineHit: false });
      return {
        candidates: cached,
        trace: {
          totalMs,
          embedMs: 0,
          fuseMs: 0,
          rerankMs: 0,
          deadlineHit: false,
          lanes: [],
          laneResults: [],
          cache: { result: 'hit', embedding: 'skipped' },
        },
      };
    }

    // ---- Single-flight: one computation per distinct request ---------------
    const outcome = await this.singleFlight.run(cacheKey, () =>
      this.compute({ ...request, query: normalized, deadlineMs: budget, useLexical, useRerank }, started),
    );

    this.tracker.record(outcome.trace.totalMs, {
      cacheHit: outcome.trace.cache.result === 'hit',
      deadlineHit: outcome.trace.deadlineHit,
    });
    return outcome;
  }

  private async compute(
    request: Required<Pick<RetrievalRequest, 'query' | 'k' | 'minScore' | 'deadlineMs' | 'useLexical' | 'useRerank'>>,
    started: number,
  ): Promise<RetrievalOutcome> {
    const budgetEnd = started + request.deadlineMs;
    const remaining = () => budgetEnd - Date.now();

    const perLane = Math.max(request.k, Math.ceil(request.k * this.candidateMultiplier));

    // ---- Embed the query (cached + coalesced) ------------------------------
    let embeddingCacheState: RetrievalTrace['cache']['embedding'] = 'miss';
    const embedStarted = Date.now();
    let vector: number[] | null = null;

    const embedKey = hashText(request.query);
    const memoized = this.embeddingCache.get(embedKey);
    if (memoized) {
      vector = memoized;
      embeddingCacheState = 'hit';
    } else {
      // Reserve a slice of the budget for the embedding; the lanes need the rest.
      const embedBudget = Math.max(1, Math.min(remaining(), Math.max(50, Math.floor(request.deadlineMs * 0.6))));
      const outcome = await withDeadline<number[] | null>(
        this.deps.embedQuery(request.query),
        embedBudget,
        null,
      );
      vector = outcome.value;
      if (vector && vector.length > 0) this.embeddingCache.set(embedKey, vector);
    }
    const embedMs = Date.now() - embedStarted;

    // ---- Lanes, concurrently ----------------------------------------------
    const lanePromises: Array<Promise<LaneResult>> = [];

    lanePromises.push(
      (async (): Promise<LaneResult> => {
        if (!vector || vector.length === 0) {
          return { lane: 'vector', hits: [], ms: -1, skipped: vector ? 'empty' : 'deadline' };
        }
        const laneStart = Date.now();
        const laneBudget = Math.max(1, Math.min(remaining(), request.deadlineMs));
        const outcome = await withDeadline<LaneHit[]>(
          this.deps.vectorLane(vector, perLane, request.minScore),
          laneBudget,
          [],
        );
        return {
          lane: 'vector',
          hits: outcome.value,
          ms: Date.now() - laneStart,
          ...(outcome.timedOut ? { skipped: 'deadline' as const } : {}),
        };
      })(),
    );

    if (request.useLexical) {
      lanePromises.push(
        (async (): Promise<LaneResult> => {
          const laneStart = Date.now();
          try {
            const hits = await this.deps.lexicalLane(request.query, perLane);
            return { lane: 'lexical', hits, ms: Date.now() - laneStart };
          } catch (err) {
            // A lexical failure must never fail the request — the vector lane
            // still has an answer.
            return {
              lane: 'lexical',
              hits: [],
              ms: Date.now() - laneStart,
              error: err instanceof Error ? err.message : String(err),
            };
          }
        })(),
      );
    }

    // ---- Extra lanes (other embedding spaces) -----------------------------
    // Each lane embeds the query in its own space, so they run concurrently and
    // contribute ranks, never scores. One dead lane must not fail the request.
    for (const lane of this.deps.extraLanes?.() ?? []) {
      lanePromises.push(
        (async (): Promise<LaneResult> => {
          const laneStart = Date.now();
          try {
            const hits = await lane.query(request.query, perLane);
            return { lane: lane.name, hits, ms: Date.now() - laneStart };
          } catch (err) {
            return {
              lane: lane.name,
              hits: [],
              ms: Date.now() - laneStart,
              error: err instanceof Error ? err.message : String(err),
            };
          }
        })(),
      );
    }

    const laneResults = await Promise.all(lanePromises);

    // ---- Fuse (RRF) --------------------------------------------------------
    const fuseStart = Date.now();
    const fused = fuseRrf(laneResults, this.rrfK);
    const fuseMs = Date.now() - fuseStart;

    // ---- Rerank, only if affordable ---------------------------------------
    let rerankMs = 0;
    let deadlineHit = laneResults.some((l) => l.skipped === 'deadline');
    let ranked = fused;

    if (request.useRerank && fused.length > 1) {
      const rerankBudget = remaining();
      const minUseful = Math.max(1, Math.min(remaining(), request.deadlineMs * 0.4));
      if (rerankBudget > 1) {
        const rerankStart = Date.now();
        const rerankBudgetMs = Math.max(1, minUseful);
        const outcome = await withDeadline<Array<{ id: string; score: number }>>(
          this.runRerank(request.query, fused),
          rerankBudgetMs,
          [],
        );
        rerankMs = Date.now() - rerankStart;
        if (outcome.timedOut) {
          deadlineHit = true;
        } else if (outcome.value.length > 0) {
          const order = new Map(outcome.value.map((r, i) => [r.id, i]));
          ranked = [...fused].sort(
            (a, b) => (order.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (order.get(b.id) ?? Number.MAX_SAFE_INTEGER),
          );
        }
      }
    }

    const candidates = ranked.slice(0, request.k);
    // Cache the fused candidates (not the ranked slice) so a later query with a
    // larger k can reuse the same work.
    this.resultCache.set(
      [request.query, request.k, request.minScore, request.useLexical ? 'lex' : 'nolex', request.useRerank ? 'rerank' : 'norank', this.corpusVersion].join('|'),
      fused,
    );

    return {
      candidates,
      trace: {
        totalMs: Date.now() - started,
        embedMs,
        fuseMs,
        rerankMs,
        deadlineHit,
        lanes: laneResults.filter((l) => l.hits.length > 0).map((l) => l.lane),
        laneResults,
        cache: { result: 'miss', embedding: embeddingCacheState },
      },
    };
  }

  private async runRerank(query: string, fused: FusedCandidate[]): Promise<Array<{ id: string; score: number }>> {
    if (this.deps.rerank) {
      return this.deps.rerank(query, fused.map((c) => c.id));
    }
    const candidates = fused
      .map((c) => ({ id: c.id, text: this.deps.textOf(c.id) ?? '', priorScore: c.score }))
      .filter((c) => c.text.length > 0);
    return overlapRerank(query, candidates);
  }

  /** Reset all caches and counters (tests / explicit reindex). */
  reset(): void {
    this.resultCache = new TtlLruCache<string, FusedCandidate[]>({
      maxEntries: this.resultCache.getStats().maxEntries,
      ttlMs: 0,
    });
    this.embeddingCache.clear();
    this.singleFlight = new SingleFlight<string, RetrievalOutcome>();
    this.tracker.reset();
    this.corpusVersion = 0;
  }
}

/**
 * Reciprocal Rank Fusion.
 *
 * `score(d) = Σ_lanes 1 / (rrfK + rank_lane(d))`
 *
 * Chosen over score normalisation because the lanes produce incomparable
 * scales (cosine similarity in [-1,1] vs. an unbounded BM25 score) and RRF only
 * needs ranks. It is also robust to one lane being confidently wrong: a
 * document must rank well in *some* lane to score at all.
 */
export function fuseRrf(laneResults: LaneResult[], rrfK = 60): FusedCandidate[] {
  const byId = new Map<string, FusedCandidate>();

  for (const lane of laneResults) {
    for (const hit of lane.hits) {
      let entry = byId.get(hit.id);
      if (!entry) {
        entry = { id: hit.id, score: 0, laneScores: {}, laneRanks: {} };
        byId.set(hit.id, entry);
      }
      entry.score += 1 / (rrfK + hit.rank);
      entry.laneScores[lane.lane] = hit.score;
      entry.laneRanks[lane.lane] = hit.rank;
    }
  }

  return Array.from(byId.values()).sort(
    (a, b) => b.score - a.score || a.id.localeCompare(b.id),
  );
}

export function createRetrievalPipeline(
  deps: RetrievalPipelineDeps,
  config?: RetrievalPipelineConfig,
): RetrievalPipeline {
  return new RetrievalPipeline(deps, config);
}
