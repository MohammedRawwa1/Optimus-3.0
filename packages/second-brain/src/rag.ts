/**
 * RAG Engine
 *
 * Retrieval-Augmented Generation over the second-brain vector store.
 * Documents are chunked, embedded through a pluggable EmbeddingProvider, and
 * indexed in a vector index for cosine-similarity search. The result is a
 * persistent, offline-capable knowledge base that any agent or the chat
 * pipeline can query.
 *
 * Retrieval is served by `RetrievalPipeline`, not by a bare ANN call:
 *
 *   - a vector lane and a BM25 lexical lane run CONCURRENTLY, then fuse by
 *     reciprocal rank, so recall improves without paying both latencies;
 *   - query embeddings and whole results are cached, and concurrent identical
 *     queries are coalesced into one computation;
 *   - every stage is bounded by a latency budget, and any degradation is
 *     reported in the trace rather than hidden.
 *
 * The engine persists to a single JSON file (default ~/.optimus/rag.json) so the
 * knowledge base survives restarts without a database.
 *
 * Additional embedding *lanes* can be registered at runtime. Each lane is a
 * separate vector space with its own encoder, contributed to the fusion by rank
 * — the point being that a second model retrieves different documents, and rank
 * fusion is the only sound way to combine spaces whose scores are not
 * comparable.
 */

import { EventBus, globalEventBus } from '@optimus/core';
import { VectorIndex } from './hnsw-lite.js';
import { chunkText, type ChunkOptions, type EmbeddingProvider } from './embeddings.js';
import { LexicalIndex } from './lexical-index.js';
import { hashText, type CacheStats, type SingleFlightStats } from './retrieval-cache.js';
import {
  RetrievalPipeline,
  type LatencySummary,
  type RetrievalTrace,
} from './retrieval-pipeline.js';
import {
  createLaneRegistry,
  type EmbeddingLaneRegistry,
  type LaneAvailability,
  type LaneEncoder,
  type LaneStats,
} from './embedding-lanes.js';

// =============================================================================
// Types
// =============================================================================

export interface RagDocument {
  id: string;
  title: string;
  source: string;
  mime: string;
  size: number;
  chunkCount: number;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface RagChunk {
  id: string;
  documentId: string;
  index: number;
  text: string;
  metadata: Record<string, unknown>;
}

export interface RagSearchResult {
  chunkId: string;
  documentId: string;
  text: string;
  /** Cosine similarity from the vector lane; 0 for lexical-only hits. */
  score: number;
  /** Reciprocal-rank-fusion score that decided the ordering. */
  fusedScore?: number;
  /** Which lanes retrieved this chunk: 'vector' and/or 'lexical'. */
  lanes?: string[];
  /** Per-lane rank, for explainability. */
  laneRanks?: Record<string, number>;
  source: string;
  title: string;
  metadata: Record<string, unknown>;
}

export interface RagIngestInput {
  text: string;
  source: string;
  title?: string;
  mime?: string;
  size?: number;
  metadata?: Record<string, unknown>;
  /** Provide a stable id to upsert (re-ingesting the same file replaces it). */
  id?: string;
}

export interface RagIngestResult {
  document: RagDocument;
  chunks: number;
  embeddingModel: string;
}

export interface RagStats {
  documents: number;
  chunks: number;
  vectors: number;
  embeddingProvider: string;
  embeddingModel: string;
  dimensions: number;
  persistedTo: string | null;
}

export interface RagEngineConfig {
  embeddingProvider: EmbeddingProvider;
  /** JSON persistence path. Set to null to disable persistence. */
  persistPath?: string | null;
  /** Chunking options. */
  chunk?: ChunkOptions;
  /** Default similarity threshold for search (default 0.2). */
  minScore?: number;
  /** Vector index metric (default 'cosine'). */
  metric?: 'cosine' | 'dot' | 'euclidean';
  /** Base name for the embedding-lane collections (default 'rag'). */
  laneBaseName?: string;
}

interface PersistedRag {
  version: 1;
  provider: { id: string; model: string; dimensions: number };
  documents: RagDocument[];
  chunks: RagChunk[];
  vectors: Array<[string, number[]]>;
}

// =============================================================================
// RagEngine
// =============================================================================

/** Default wall-clock budget for one retrieval, in ms. */
const DEFAULT_RETRIEVAL_DEADLINE_MS = 1500;

/** Query-embedding cache size per engine instance. */
const QUERY_EMBEDDING_CACHE_SIZE = 2000;

/** Chunk-text embedding memo size (dedupes identical text across documents). */
const CHUNK_EMBEDDING_MEMO_SIZE = 20000;

export class RagEngine {
  private provider: EmbeddingProvider;
  private index: VectorIndex;
  private documents: Map<string, RagDocument> = new Map();
  private chunks: Map<string, RagChunk> = new Map();
  private persistPath: string | null;
  private chunkOptions: ChunkOptions;
  private minScore: number;
  private dirty = false;

  /** BM25 lane, kept in lockstep with `chunks`. */
  private lexical = new LexicalIndex();
  /** Content-addressed memo so identical chunk text is embedded once. */
  private chunkEmbeddingMemo: Map<string, number[]> = new Map();
  /** In-flight save, so concurrent callers share one write instead of many. */
  private saveInFlight: Promise<boolean> | null = null;
  private retrieval: RetrievalPipeline;
  /**
   * Additional embedding spaces. Empty by default: the engine indexes with one
   * provider, and every extra lane is an opt-in second (third…) opinion whose
   * results join the fusion by *rank*, never by score.
   */
  private lanes: EmbeddingLaneRegistry | null = null;
  private laneBaseName: string;

  constructor(config: RagEngineConfig) {
    this.provider = config.embeddingProvider;
    this.persistPath = config.persistPath === undefined ? null : config.persistPath;
    this.chunkOptions = config.chunk ?? {};
    this.minScore = config.minScore ?? 0.2;
    this.index = new VectorIndex(16, 32, 100, config.metric ?? 'cosine');
    this.laneBaseName = config.laneBaseName ?? 'rag';

    this.retrieval = new RetrievalPipeline(
      {
        embedQuery: async (query) => {
          const [vector] = await this.provider.embed([query]);
          return vector ?? null;
        },
        vectorLane: async (vector, k, minScore) => {
          const hits = this.index.search(vector, k, minScore);
          return hits.map((hit, i) => ({ id: hit.id, score: hit.score, rank: i + 1 }));
        },
        lexicalLane: async (query, k) => this.lexical.search(query, { k }),
        textOf: (id) => this.chunks.get(id)?.text,
        // Registering no lane leaves this empty, so the single-provider path is
        // unchanged (and its result cache stays valid).
        extraLanes: () =>
          this.lanes
            ? this.lanes
                .lanes()
                .filter((lane) => lane.count > 0)
                .map((lane) => ({
                  name: lane.name,
                  query: async (query: string, k: number) => {
                    const rows = await lane.query(query, k);
                    return rows.map((row, i) => ({ id: row.id, score: row.score, rank: i + 1 }));
                  },
                }))
            : [],
      },
      {
        deadlineMs: DEFAULT_RETRIEVAL_DEADLINE_MS,
        embeddingCacheSize: QUERY_EMBEDDING_CACHE_SIZE,
      },
    );
  }

  get embeddingProvider(): EmbeddingProvider {
    return this.provider;
  }

  get size(): number {
    return this.documents.size;
  }

  // ---------------------------------------------------------------------------
  // Persistence
  // ---------------------------------------------------------------------------

  async load(): Promise<{ loaded: boolean; documents: number; chunks: number }> {
    if (!this.persistPath) return { loaded: false, documents: 0, chunks: 0 };
    const fs = await import('node:fs');
    try {
      if (!fs.existsSync(this.persistPath)) return { loaded: false, documents: 0, chunks: 0 };
      const raw = fs.readFileSync(this.persistPath, 'utf-8');
      const data = JSON.parse(raw) as PersistedRag;

      for (const doc of data.documents ?? []) this.documents.set(doc.id, doc);
      for (const chunk of data.chunks ?? []) this.chunks.set(chunk.id, chunk);
      for (const [id, vec] of data.vectors ?? []) {
        const chunk = this.chunks.get(id);
        this.index.add(id, vec, {
          documentId: chunk?.documentId,
          text: chunk?.text,
          index: chunk?.index,
        });
        // `vectorCache` backs serialization, and the lexical lane needs the
        // text. Omitting these here made the next save() write an EMPTY vectors
        // array — every previously persisted embedding was dropped as soon as
        // one new document was ingested in a later session.
        this.vectorCache.set(id, vec);
      }
      for (const chunk of this.chunks.values()) {
        this.lexical.add({ id: chunk.id, text: chunk.text });
      }
      // Lane vectors are process-local, so a reloaded corpus has to be
      // re-embedded into every registered lane — only the ids a lane is missing,
      // so it is a no-op when nothing changed.
      await this.backfillLanes();
      // A fresh corpus must not serve results cached against the old one.
      this.retrieval.invalidate();

      globalEventBus.emit(
        EventBus.createEvent('brain:memory-retrieved', 'rag-engine', {
          action: 'loaded',
          documents: this.documents.size,
          chunks: this.chunks.size,
        }),
      );
      return { loaded: true, documents: this.documents.size, chunks: this.chunks.size };
    } catch (err) {
      globalEventBus.emit(
        EventBus.createEvent('system:warn', 'rag-engine', {
          message: `Failed to load RAG store: ${err instanceof Error ? err.message : String(err)}`,
        }),
      );
      return { loaded: false, documents: 0, chunks: 0 };
    }
  }

  /**
   * Persist the whole store.
   *
   * Writes a temp file and renames it into place, so a crash mid-write leaves
   * the previous snapshot intact rather than a truncated file that fails to
   * load. Concurrent callers share a single in-flight write: a burst of ingests
   * must not rewrite the entire corpus once per document.
   */
  async save(): Promise<boolean> {
    if (!this.persistPath) return false;
    if (this.saveInFlight) return this.saveInFlight;
    this.saveInFlight = this.writeSnapshot().finally(() => {
      this.saveInFlight = null;
    });
    return this.saveInFlight;
  }

  private async writeSnapshot(): Promise<boolean> {
    if (!this.persistPath) return false;
    const target = this.persistPath;
    const fs = await import('node:fs');
    const path = await import('node:path');
    const wasDirty = this.dirty;
    try {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      const payload: PersistedRag = {
        version: 1,
        provider: { id: this.provider.id, model: this.provider.model, dimensions: this.provider.dimensions },
        documents: Array.from(this.documents.values()),
        chunks: Array.from(this.chunks.values()),
        vectors: this.serializeVectors(),
      };
      const tmp = `${target}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(payload), 'utf-8');
      fs.renameSync(tmp, target);
      // Only clear the flag we observed; a mutation during the write must still
      // be persisted by the next save.
      if (wasDirty) this.dirty = false;
      return true;
    } catch (err) {
      globalEventBus.emit(
        EventBus.createEvent('system:error', 'rag-engine', {
          message: `Failed to persist RAG store: ${err instanceof Error ? err.message : String(err)}`,
        }),
      );
      return false;
    }
  }

  /**
   * Settle persistence: join any running write, then write if still dirty.
   * Call before process exit (or in tests) when durability matters.
   */
  async flush(): Promise<boolean> {
    if (this.saveInFlight) await this.saveInFlight.catch(() => undefined);
    if (this.dirty) return this.save();
    return true;
  }

  /** Access the raw vectors for serialization. VectorIndex keeps them private. */
  private vectorCache: Map<string, number[]> = new Map();

  private serializeVectors(): Array<[string, number[]]> {
    return Array.from(this.vectorCache.entries());
  }

  async maybeSave(): Promise<void> {
    if (this.dirty) await this.save();
  }

  // ---------------------------------------------------------------------------
  // Ingestion
  // ---------------------------------------------------------------------------

  async ingest(input: RagIngestInput): Promise<RagIngestResult> {
    const id = input.id ?? `doc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const now = new Date().toISOString();

    // Upsert: remove any previous version of this document first.
    if (this.documents.has(id)) this.deleteDocument(id);

    const pieces = chunkText(input.text, this.chunkOptions);
    const newChunks: Array<{ id: string; text: string; metadata?: Record<string, unknown> }> = [];
    const document: RagDocument = {
      id,
      title: input.title || deriveTitle(input.source),
      source: input.source,
      mime: input.mime || 'text/plain',
      size: input.size ?? input.text.length,
      chunkCount: pieces.length,
      metadata: input.metadata ?? {},
      createdAt: now,
      updatedAt: now,
    };
    this.documents.set(id, document);

    if (pieces.length > 0) {
      const vectors = await this.embedChunkTexts(pieces.map((p) => p.text));
      for (let i = 0; i < pieces.length; i++) {
        const chunkId = `${id}:${pieces[i].index}`;
        const chunk: RagChunk = {
          id: chunkId,
          documentId: id,
          index: pieces[i].index,
          text: pieces[i].text,
          metadata: { ...document.metadata, source: document.source, title: document.title },
        };
        this.chunks.set(chunkId, chunk);
        const vector = vectors[i] ?? vectors[vectors.length - 1] ?? [];
        this.vectorCache.set(chunkId, vector);
        this.index.add(chunkId, vector, { documentId: id, text: chunk.text, index: chunk.index });
        // Lexical lane stays in lockstep with the chunk store.
        this.lexical.add({ id: chunkId, text: chunk.text });
        newChunks.push({ id: chunkId, text: chunk.text, metadata: chunk.metadata });
      }
      // Every embedding lane must see the new chunks, in its own space.
      if (newChunks.length > 0) await this.lanes?.ingest(newChunks);
    }

    // New content means previously cached results are stale.
    this.retrieval.invalidate();
    this.dirty = true;
    globalEventBus.emit(
      EventBus.createEvent('brain:memory-stored', 'rag-engine', {
        action: 'ingest',
        documentId: id,
        source: document.source,
        chunks: pieces.length,
        provider: this.provider.id,
      }),
    );

    return { document, chunks: pieces.length, embeddingModel: this.provider.model };
  }

  deleteDocument(documentId: string): boolean {
    const doc = this.documents.get(documentId);
    if (!doc) return false;

    for (const [chunkId, chunk] of this.chunks) {
      if (chunk.documentId === documentId) {
        this.chunks.delete(chunkId);
        this.vectorCache.delete(chunkId);
        this.index.remove(chunkId);
        this.lexical.remove(chunkId);
        this.lanes?.remove(chunkId);
      }
    }
    this.documents.delete(documentId);
    this.retrieval.invalidate();
    this.dirty = true;

    globalEventBus.emit(
      EventBus.createEvent('brain:memory-stored', 'rag-engine', {
        action: 'delete',
        documentId,
      }),
    );
    return true;
  }

  // ---------------------------------------------------------------------------
  // Retrieval
  // ---------------------------------------------------------------------------

  /**
   * Hybrid, budgeted retrieval.
   *
   * `score` keeps its original meaning — cosine similarity from the vector lane
   * — so existing callers and thresholds behave unchanged. Documents found only
   * by the lexical lane report `score: 0` and list `lexical` in `lanes`; order is
   * driven by the fused score. Use `searchWithTrace` when you need the full
   * picture.
   */
  async search(query: string, k = 5, minScore?: number): Promise<RagSearchResult[]> {
    const { candidates } = await this.retrieve(query, k, minScore);
    return this.hydrate(candidates);
  }

  /** Same retrieval as `search`, plus per-stage timings and cache accounting. */
  async searchWithTrace(
    query: string,
    k = 5,
    minScore?: number,
    options: { deadlineMs?: number; useLexical?: boolean; useRerank?: boolean } = {},
  ): Promise<{ results: RagSearchResult[]; trace: RetrievalTrace }> {
    const { candidates, trace } = await this.retrieve(query, k, minScore, options);
    return { results: this.hydrate(candidates), trace };
  }

  private async retrieve(
    query: string,
    k: number,
    minScore?: number,
    options: { deadlineMs?: number; useLexical?: boolean; useRerank?: boolean } = {},
  ) {
    if (!query.trim() || this.index.size === 0) {
      return {
        candidates: [],
        trace: emptyTrace(),
      };
    }
    return this.retrieval.retrieve({
      query,
      k: Math.max(1, k),
      minScore: minScore ?? this.minScore,
      deadlineMs: options.deadlineMs,
      useLexical: options.useLexical,
      useRerank: options.useRerank,
    });
  }

  /** Attach chunk and document bodies to fused candidates. */
  private hydrate(candidates: Array<{ id: string; score: number; laneScores: Record<string, number>; laneRanks: Record<string, number> }>): RagSearchResult[] {
    const results: RagSearchResult[] = [];
    for (const candidate of candidates) {
      const chunk = this.chunks.get(candidate.id);
      if (!chunk) continue;
      const doc = this.documents.get(chunk.documentId);
      results.push({
        chunkId: chunk.id,
        documentId: chunk.documentId,
        text: chunk.text,
        score: candidate.laneScores.vector ?? 0,
        fusedScore: candidate.score,
        lanes: Object.keys(candidate.laneScores),
        laneRanks: candidate.laneRanks,
        source: doc?.source ?? 'unknown',
        title: doc?.title ?? 'Untitled',
        metadata: chunk.metadata,
      });
    }
    return results;
  }

  /**
   * Embed chunk texts, reusing vectors for text already embedded.
   *
   * Only cache misses go to the provider, in one batched call, so re-ingesting a
   * document (or two documents sharing boilerplate) costs the genuinely new
   * work instead of the whole document again.
   */
  private async embedChunkTexts(texts: string[]): Promise<number[][]> {
    const keys = texts.map((t) => hashText(t));
    const out: number[][] = new Array(texts.length);
    const missIndexes: number[] = [];
    const missTexts: string[] = [];

    for (let i = 0; i < texts.length; i++) {
      const memo = this.chunkEmbeddingMemo.get(keys[i]);
      if (memo) out[i] = memo;
      else {
        missIndexes.push(i);
        missTexts.push(texts[i]);
      }
    }

    if (missTexts.length > 0) {
      const embedded = await this.provider.embed(missTexts);
      for (let j = 0; j < missIndexes.length; j++) {
        const vector = embedded[j] ?? [];
        out[missIndexes[j]] = vector;
        if (vector.length === 0) continue;
        this.chunkEmbeddingMemo.set(keys[missIndexes[j]], vector);
        while (this.chunkEmbeddingMemo.size > CHUNK_EMBEDDING_MEMO_SIZE) {
          const oldest = this.chunkEmbeddingMemo.keys().next();
          if (oldest.done) break;
          this.chunkEmbeddingMemo.delete(oldest.value);
        }
      }
    }

    return out;
  }

  // ---------------------------------------------------------------------------
  // Extra embedding lanes
  // ---------------------------------------------------------------------------

  /**
   * Register an additional embedding space and backfill the current corpus into
   * it. Returns whether the lane is usable, so a dead provider is reported to
   * the caller instead of silently degrading retrieval.
   *
   * Backfilling embeds every stored chunk once with the new encoder — the cost
   * of adding a model, paid once.
   */
  async registerEmbeddingLane(encoder: LaneEncoder, name?: string): Promise<LaneAvailability> {
    if (!this.lanes) this.lanes = createLaneRegistry({ baseName: this.laneBaseName });

    const availability = await this.lanes.tryRegister({ encoder, ...(name ? { name } : {}) });
    if (availability.available) {
      await this.backfillLanes();
      // Cached results predate this lane, so they must not be served.
      this.retrieval.invalidate();
    }
    return availability;
  }

  /** Stop contributing a lane to fusion. Its vectors are dropped. */
  removeEmbeddingLane(name: string): boolean {
    if (!this.lanes) return false;
    const lane = this.lanes.lane(name);
    if (!lane) return false;
    lane.clear();
    this.retrieval.invalidate();
    return true;
  }

  /** Per-lane health: model, space fingerprint, row count, failures. */
  getLaneStats(): { baseName: string; laneCount: number; lanes: LaneStats[]; unavailable: LaneAvailability[] } | null {
    return this.lanes ? this.lanes.stats() : null;
  }

  /**
   * Embed every stored chunk into any registered lane that is missing it.
   *
   * The guard is "a lane exists", not "a lane has rows": a freshly registered
   * lane is empty, so keying off the row count would skip the first backfill and
   * leave the lane empty forever.
   */
  private async backfillLanes(): Promise<void> {
    if (!this.lanes || this.lanes.names().length === 0) return;
    const rows = [...this.chunks.values()].map((chunk) => ({
      id: chunk.id,
      text: chunk.text,
      metadata: chunk.metadata as Record<string, unknown>,
    }));
    if (rows.length === 0) return;
    await this.lanes.backfill(rows);
  }

  /** Retrieval latency percentiles, cache statistics, and lane health. */
  getRetrievalStats(): {
    latency: LatencySummary;
    resultCache: CacheStats;
    embeddingCache: CacheStats;
    singleFlight: SingleFlightStats;
    lexical: ReturnType<LexicalIndex['getStats']>;
  } {
    return {
      latency: this.retrieval.latency,
      resultCache: this.retrieval.resultCacheStats,
      embeddingCache: this.retrieval.embeddingCacheStats,
      singleFlight: this.retrieval.singleFlightStats,
      lexical: this.lexical.getStats(),
    };
  }

  /** Build a compact context block for prompt injection. */
  async buildContext(query: string, k = 5, maxChars = 4000): Promise<{ context: string; hits: RagSearchResult[] }> {
    const hits = await this.search(query, k);
    if (hits.length === 0) return { context: '', hits: [] };

    const parts: string[] = [];
    let used = 0;
    for (const hit of hits) {
      const block = `[${hit.title}] (${hit.source}, score ${hit.score.toFixed(3)})\n${hit.text}`;
      if (used + block.length > maxChars) break;
      parts.push(block);
      used += block.length;
    }
    return { context: parts.join('\n\n---\n\n'), hits };
  }

  getDocument(id: string): RagDocument | undefined {
    return this.documents.get(id);
  }

  listDocuments(): RagDocument[] {
    return Array.from(this.documents.values()).sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
    );
  }

  getChunks(documentId: string): RagChunk[] {
    return Array.from(this.chunks.values())
      .filter((c) => c.documentId === documentId)
      .sort((a, b) => a.index - b.index);
  }

  getStats(): RagStats {
    return {
      documents: this.documents.size,
      chunks: this.chunks.size,
      vectors: this.index.size,
      embeddingProvider: this.provider.id,
      embeddingModel: this.provider.model,
      dimensions: this.provider.dimensions,
      persistedTo: this.persistPath,
    };
  }

  clear(): void {
    this.documents.clear();
    this.chunks.clear();
    this.vectorCache.clear();
    this.index.clear();
    this.lexical.clear();
    this.chunkEmbeddingMemo.clear();
    this.lanes?.clear();
    this.retrieval.invalidate();
    this.dirty = true;
  }
}

/** Trace for a retrieval that never reached the pipeline (empty corpus). */
function emptyTrace(): RetrievalTrace {
  return {
    totalMs: 0,
    embedMs: 0,
    fuseMs: 0,
    rerankMs: 0,
    deadlineHit: false,
    lanes: [],
    laneResults: [],
    cache: { result: 'miss', embedding: 'skipped' },
  };
}

function deriveTitle(source: string): string {
  const base = source.split(/[\\/]/).pop() || source;
  return base.replace(/\.[a-z0-9]+$/i, '') || base;
}

export function createRagEngine(config: RagEngineConfig): RagEngine {
  return new RagEngine(config);
}

// =============================================================================
// MCP tool surface
// =============================================================================

export interface RagMcpTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  handler: (args: Record<string, unknown>) => Promise<Record<string, unknown>>;
}

/**
 * Expose the RAG engine as MCP tools so the agent / MCP clients can retrieve
 * and manage knowledge the same way they call any other tool.
 */
export function createRagMcpTools(engine: RagEngine): RagMcpTool[] {
  return [
    {
      name: 'rag_search',
      description: 'Search the indexed knowledge base and return the most relevant passages with sources.',
      inputSchema: {
        type: 'object',
        required: ['query'],
        properties: {
          query: { type: 'string', description: 'Natural-language search query' },
          k: { type: 'number', description: 'Number of passages to return (default 5)' },
        },
      },
      handler: async (args) => {
        const query = String(args.query ?? '');
        const k = typeof args.k === 'number' ? args.k : 5;
        const hits = await engine.search(query, k);
        return { query, count: hits.length, results: hits };
      },
    },
    {
      name: 'rag_ingest',
      description: 'Add or replace a text document in the knowledge base.',
      inputSchema: {
        type: 'object',
        required: ['text', 'source'],
        properties: {
          text: { type: 'string', description: 'Full document text' },
          source: { type: 'string', description: 'Source path, URL, or identifier' },
          title: { type: 'string', description: 'Human title (optional)' },
        },
      },
      handler: async (args) => {
        const result = await engine.ingest({
          text: String(args.text ?? ''),
          source: String(args.source ?? 'inline'),
          title: args.title ? String(args.title) : undefined,
        });
        await engine.maybeSave();
        return { documentId: result.document.id, chunks: result.chunks };
      },
    },
    {
      name: 'rag_list_documents',
      description: 'List all documents currently indexed in the knowledge base.',
      inputSchema: { type: 'object', properties: {} },
      handler: async () => ({ documents: engine.listDocuments(), stats: engine.getStats() }),
    },
    {
      name: 'rag_delete_document',
      description: 'Remove a document (and its chunks) from the knowledge base.',
      inputSchema: {
        type: 'object',
        required: ['documentId'],
        properties: { documentId: { type: 'string' } },
      },
      handler: async (args) => {
        const deleted = engine.deleteDocument(String(args.documentId ?? ''));
        await engine.maybeSave();
        return { deleted };
      },
    },
    {
      name: 'rag_stats',
      description: 'Report knowledge-base statistics and the active embedding backend.',
      inputSchema: { type: 'object', properties: {} },
      handler: async () => engine.getStats() as unknown as Record<string, unknown>,
    },
  ];
}
