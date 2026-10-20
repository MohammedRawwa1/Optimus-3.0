/**
 * Embedding Providers — MIMO 2.7
 *
 * Pluggable text-embedding backends used by the RAG engine. Every provider
 * exposes the same `embed(texts)` contract so retrieval works identically
 * whether the vectors come from a cloud API, a local Ollama server, a
 * HuggingFace model running locally through transformers.js, or the
 * zero-dependency deterministic hash fallback.
 *
 * Auto-selection order (first configured wins):
 *   1. explicit `OPTIMUS_EMBEDDING_PROVIDER`
 *   2. OpenAI            (OPENAI_API_KEY / OPTIMUS_OPENAI_EMBEDDING_MODEL)
 *   3. HuggingFace API   (HUGGINGFACE_API_KEY or HF_TOKEN)
 *   4. HuggingFace local (@huggingface/transformers, if installed + enabled)
 *   5. Ollama            (OLLAMA_BASE_URL, if reachable)
 *   6. Hash              (always works, offline, deterministic)
 *
 * No provider requires a network call to *construct*; Ollama and the local
 * transformers model are probed lazily on first use and degrade gracefully.
 */

import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

// =============================================================================
// Types
// =============================================================================

export type EmbeddingProviderId =
  | 'openai'
  | 'ollama'
  | 'huggingface-api'
  | 'huggingface-local'
  | 'hash';

export interface EmbeddingProvider {
  readonly id: EmbeddingProviderId;
  readonly model: string;
  readonly dimensions: number;
  /** Embed a batch of texts. Returns one vector per input, in order. */
  embed(texts: string[]): Promise<number[][]>;
  /** Lazily verify the backend is reachable/usable. */
  healthCheck(): Promise<{ ok: boolean; message: string }>;
}

export interface EmbeddingProviderConfig {
  /** Force a specific provider instead of auto-detection. */
  provider?: EmbeddingProviderId;
  /** Override the model name for the selected provider. */
  model?: string;
  /** Base URL override (OpenAI-compatible / Ollama). */
  baseUrl?: string;
  /** API key override. */
  apiKey?: string;
  /** Vector dimensions for the deterministic hash provider (default 384). */
  dimensions?: number;
  /** Timeout in ms per request (default 30000). */
  timeoutMs?: number;
}

// =============================================================================
// Shared helpers
// =============================================================================

/** L2-normalize a vector in place-safe fashion. */
export function normalizeVector(vec: number[]): number[] {
  let norm = 0;
  for (const v of vec) norm += v * v;
  norm = Math.sqrt(norm);
  if (norm === 0) return vec;
  return vec.map((v) => v / norm);
}

async function withTimeout<T>(fn: (signal: AbortSignal) => Promise<T>, timeoutMs: number): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fn(controller.signal);
  } finally {
    clearTimeout(timer);
  }
}

// =============================================================================
// 1. Deterministic hash embeddings (zero-dependency fallback)
// =============================================================================

/**
 * Deterministic, offline embedding based on the hashing trick.
 *
 * Tokenises on Unicode word boundaries, lowercases, and accumulates a hashed
 * term-frequency vector. Not semantic like a transformer — but stable, fast,
 * and good enough for keyword-ish retrieval when nothing else is configured.
 */
export class HashEmbeddingProvider implements EmbeddingProvider {
  readonly id = 'hash' as const;
  readonly model = 'mimo-hash-embedding';
  readonly dimensions: number;

  constructor(dimensions = 384) {
    this.dimensions = dimensions;
  }

  async embed(texts: string[]): Promise<number[][]> {
    return texts.map((t) => this.embedOne(t));
  }

  private embedOne(text: string): number[] {
    const vec = new Array<number>(this.dimensions).fill(0);
    const tokens = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
    for (const token of tokens) {
      // Two independent hashes: sign + bucket (feature hashing).
      const h = fnv1a(token);
      const sign = (h & 1) === 0 ? 1 : -1;
      const bucket = h % this.dimensions;
      vec[bucket] += sign;
    }
    return normalizeVector(vec);
  }

  async healthCheck(): Promise<{ ok: boolean; message: string }> {
    return { ok: true, message: `Deterministic hash embeddings (dim=${this.dimensions}) — no API key required` };
  }
}

function fnv1a(str: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    // 32-bit FNV prime multiply
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

// =============================================================================
// 2. OpenAI-compatible embeddings
// =============================================================================

export class OpenAIEmbeddingProvider implements EmbeddingProvider {
  readonly id = 'openai' as const;
  readonly model: string;
  readonly dimensions: number;
  private apiKey: string;
  private baseUrl: string;
  private timeoutMs: number;

  constructor(config: { apiKey: string; model?: string; baseUrl?: string; dimensions?: number; timeoutMs?: number }) {
    this.apiKey = config.apiKey;
    this.model = config.model || process.env.OPTIMUS_OPENAI_EMBEDDING_MODEL || 'text-embedding-3-small';
    this.baseUrl = (config.baseUrl || process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
    this.dimensions = config.dimensions || 1536;
    this.timeoutMs = config.timeoutMs || 30000;
  }

  async embed(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return [];
    const data = await withTimeout(async (signal) => {
      const res = await fetch(`${this.baseUrl}/embeddings`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({ model: this.model, input: texts }),
        signal,
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(`OpenAI embeddings error ${res.status}: ${body.slice(0, 200)}`);
      }
      return (await res.json()) as { data?: Array<{ embedding: number[] }> };
    }, this.timeoutMs);

    return (data.data ?? []).map((d) => d.embedding);
  }

  async healthCheck(): Promise<{ ok: boolean; message: string }> {
    try {
      const [vec] = await this.embed(['ping']);
      return { ok: !!vec && vec.length > 0, message: `OpenAI embeddings OK (${this.model})` };
    } catch (err) {
      return { ok: false, message: `OpenAI embeddings failed: ${err instanceof Error ? err.message : String(err)}` };
    }
  }
}

// =============================================================================
// 3. Ollama local embeddings
// =============================================================================

export class OllamaEmbeddingProvider implements EmbeddingProvider {
  readonly id = 'ollama' as const;
  readonly model: string;
  dimensions: number;
  private baseUrl: string;
  private timeoutMs: number;

  constructor(config: { model?: string; baseUrl?: string; dimensions?: number; timeoutMs?: number } = {}) {
    this.model = config.model || process.env.OPTIMUS_OLLAMA_EMBEDDING_MODEL || 'nomic-embed-text';
    this.baseUrl = (config.baseUrl || process.env.OLLAMA_BASE_URL || 'http://localhost:11434').replace(/\/+$/, '');
    this.dimensions = config.dimensions || 768;
    this.timeoutMs = config.timeoutMs || 60000;
  }

  async embed(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return [];
    // Newer Ollama (>=0.1.36) exposes /api/embed with batched input.
    try {
      const data = await withTimeout(async (signal) => {
        const res = await fetch(`${this.baseUrl}/api/embed`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ model: this.model, input: texts }),
          signal,
        });
        if (!res.ok) throw new Error(`Ollama /api/embed ${res.status}`);
        return (await res.json()) as { embeddings?: number[][] };
      }, this.timeoutMs);
      if (data.embeddings && data.embeddings.length > 0) {
        this.dimensions = data.embeddings[0].length;
        return data.embeddings;
      }
    } catch {
      // Fall through to the legacy single-prompt endpoint.
    }

    // Legacy endpoint: one call per text.
    const out: number[][] = [];
    for (const text of texts) {
      const data = await withTimeout(async (signal) => {
        const res = await fetch(`${this.baseUrl}/api/embeddings`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ model: this.model, prompt: text }),
          signal,
        });
        if (!res.ok) throw new Error(`Ollama /api/embeddings ${res.status}`);
        return (await res.json()) as { embedding?: number[] };
      }, this.timeoutMs);
      if (!data.embedding) throw new Error('Ollama returned no embedding');
      this.dimensions = data.embedding.length;
      out.push(data.embedding);
    }
    return out;
  }

  async healthCheck(): Promise<{ ok: boolean; message: string }> {
    try {
      const [vec] = await this.embed(['ping']);
      return { ok: !!vec && vec.length > 0, message: `Ollama embeddings OK (${this.model})` };
    } catch (err) {
      return { ok: false, message: `Ollama unreachable: ${err instanceof Error ? err.message : String(err)}` };
    }
  }
}

// =============================================================================
// 4. HuggingFace Inference API embeddings
// =============================================================================

export class HuggingFaceApiEmbeddingProvider implements EmbeddingProvider {
  readonly id = 'huggingface-api' as const;
  readonly model: string;
  dimensions: number;
  private apiKey: string;
  private timeoutMs: number;

  constructor(config: { apiKey: string; model?: string; dimensions?: number; timeoutMs?: number }) {
    this.apiKey = config.apiKey;
    this.model = config.model || process.env.OPTIMUS_HF_EMBEDDING_MODEL || 'sentence-transformers/all-MiniLM-L6-v2';
    this.dimensions = config.dimensions || 384;
    this.timeoutMs = config.timeoutMs || 30000;
  }

  async embed(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return [];
    const data = await withTimeout(async (signal) => {
      const res = await fetch(`https://api-inference.huggingface.co/models/${this.model}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({ inputs: texts, options: { wait_for_model: true } }),
        signal,
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(`HuggingFace API error ${res.status}: ${body.slice(0, 200)}`);
      }
      return (await res.json()) as unknown;
    }, this.timeoutMs);

    // Response is number[][] for a batch, or number[] for a single input.
    let vectors: number[][];
    if (Array.isArray(data) && Array.isArray(data[0])) {
      vectors = data as number[][];
    } else if (Array.isArray(data) && typeof data[0] === 'number') {
      vectors = [data as number[]];
    } else {
      throw new Error('Unexpected HuggingFace embedding response shape');
    }
    if (vectors[0]) this.dimensions = vectors[0].length;
    return vectors;
  }

  async healthCheck(): Promise<{ ok: boolean; message: string }> {
    try {
      const [vec] = await this.embed(['ping']);
      return { ok: !!vec && vec.length > 0, message: `HuggingFace API embeddings OK (${this.model})` };
    } catch (err) {
      return { ok: false, message: `HuggingFace API failed: ${err instanceof Error ? err.message : String(err)}` };
    }
  }
}

// =============================================================================
// 5. HuggingFace local embeddings (transformers.js)
// =============================================================================

/**
 * Runs a HuggingFace sentence-transformer locally through transformers.js
 * (`@huggingface/transformers`). The package is optional — install it with:
 *
 *   pnpm add @huggingface/transformers -F @optimus/second-brain
 *
 * The model is downloaded on first use and cached under OPTIMUS_MODELS_DIR
 * (defaults to ~/.optimus/models). Everything degrades gracefully: if the package
 * or model is unavailable, `embed()` throws and the RAG engine falls back.
 */
export class HuggingFaceLocalEmbeddingProvider implements EmbeddingProvider {
  readonly id = 'huggingface-local' as const;
  readonly model: string;
  dimensions: number;
  private extractor: unknown = null;
  private loading: Promise<unknown> | null = null;

  constructor(config: { model?: string; dimensions?: number } = {}) {
    this.model = config.model || process.env.OPTIMUS_HF_EMBEDDING_MODEL || 'Xenova/all-MiniLM-L6-v2';
    this.dimensions = config.dimensions || 384;
  }

  private async getExtractor(): Promise<(texts: string[], opts: unknown) => Promise<unknown>> {
    if (this.extractor) return this.extractor as (texts: string[], opts: unknown) => Promise<unknown>;
    if (!this.loading) {
      this.loading = (async () => {
        const mod = require('@huggingface/transformers') as {
          pipeline: (task: string, model: string, opts?: unknown) => Promise<unknown>;
          env?: { cacheDir?: string };
        };
        const { homedir } = require('node:os') as typeof import('node:os');
        const { join } = require('node:path') as typeof import('node:path');
        const { existsSync, mkdirSync } = require('node:fs') as typeof import('node:fs');
        const cacheDir = process.env.OPTIMUS_MODELS_DIR || join(homedir(), '.optimus', 'models');
        if (!existsSync(cacheDir)) mkdirSync(cacheDir, { recursive: true });
        if (mod.env) mod.env.cacheDir = cacheDir;
        const extractor = await mod.pipeline('feature-extraction', this.model);
        this.extractor = extractor;
        return extractor;
      })();
    }
    return (await this.loading) as (texts: string[], opts: unknown) => Promise<unknown>;
  }

  async embed(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return [];
    const extractor = await this.getExtractor();
    const output = (await extractor(texts, { pooling: 'mean', normalize: true })) as {
      tolist?: () => unknown;
      dims?: number[];
      data?: Float32Array;
    };

    // transformers.js Tensor exposes .tolist() in recent versions.
    if (typeof output.tolist === 'function') {
      const list = output.tolist();
      const vectors = this.coerce2D(list);
      if (vectors[0]) this.dimensions = vectors[0].length;
      return vectors;
    }

    // Fallback: raw flat data + dims
    if (output.data && output.dims) {
      const [rows, cols] = output.dims.length === 2 ? output.dims : [1, output.dims[0]];
      const vectors: number[][] = [];
      for (let r = 0; r < rows; r++) {
        vectors.push(Array.from(output.data.slice(r * cols, (r + 1) * cols)));
      }
      if (vectors[0]) this.dimensions = vectors[0].length;
      return vectors;
    }

    throw new Error('Unrecognized transformers.js output');
  }

  private coerce2D(list: unknown): number[][] {
    if (Array.isArray(list) && Array.isArray(list[0])) {
      // Could be number[][] or (for a single input) number[][][] — normalize.
      if (Array.isArray((list[0] as unknown[])[0])) {
        return (list as number[][][]).map((rows) => rows[0]);
      }
      return list as number[][];
    }
    if (Array.isArray(list) && typeof list[0] === 'number') return [list as number[]];
    throw new Error('Unrecognized embedding list shape');
  }

  async healthCheck(): Promise<{ ok: boolean; message: string }> {
    try {
      const [vec] = await this.embed(['ping']);
      return { ok: !!vec && vec.length > 0, message: `Local HuggingFace embeddings OK (${this.model})` };
    } catch (err) {
      return {
        ok: false,
        message: `Local HuggingFace model unavailable: ${err instanceof Error ? err.message : String(err)}. Install with "pnpm add @huggingface/transformers -F @optimus/second-brain".`,
      };
    }
  }
}

// =============================================================================
// Auto-detection / factory
// =============================================================================

/** True if the optional transformers.js package can be resolved. */
export function isLocalTransformersAvailable(): boolean {
  try {
    require.resolve('@huggingface/transformers');
    return true;
  } catch {
    return false;
  }
}

/** Pick a provider based on explicit config then environment. */
export function createEmbeddingProvider(config: EmbeddingProviderConfig = {}): EmbeddingProvider {
  const timeoutMs = config.timeoutMs;

  if (config.provider) {
    return build(config.provider, config);
  }

  const envProvider = process.env.OPTIMUS_EMBEDDING_PROVIDER as EmbeddingProviderId | undefined;
  if (envProvider) return build(envProvider, config);

  const openaiKey = config.apiKey || process.env.OPENAI_API_KEY;
  if (openaiKey) return new OpenAIEmbeddingProvider({ apiKey: openaiKey, model: config.model, baseUrl: config.baseUrl, timeoutMs });

  const hfKey = process.env.HUGGINGFACE_API_KEY || process.env.HF_TOKEN;
  if (hfKey) return new HuggingFaceApiEmbeddingProvider({ apiKey: hfKey, model: config.model, timeoutMs });

  const localEnabled =
    process.env.OPTIMUS_LOCAL_EMBEDDINGS === 'true' ||
    process.env.OPTIMUS_LOCAL_EMBEDDINGS === '1' ||
    isLocalTransformersAvailable();
  if (localEnabled) return new HuggingFaceLocalEmbeddingProvider({ model: config.model });

  // Ollama is probed lazily by healthCheck; select it if a base URL is configured.
  if (process.env.OLLAMA_BASE_URL || process.env.OPTIMUS_EMBEDDING_PROVIDER === 'ollama') {
    return new OllamaEmbeddingProvider({ model: config.model, baseUrl: config.baseUrl, timeoutMs });
  }

  return new HashEmbeddingProvider(config.dimensions);
}

function build(id: EmbeddingProviderId, config: EmbeddingProviderConfig): EmbeddingProvider {
  switch (id) {
    case 'openai': {
      const apiKey = config.apiKey || process.env.OPENAI_API_KEY;
      if (!apiKey) return new HashEmbeddingProvider(config.dimensions);
      return new OpenAIEmbeddingProvider({ apiKey, model: config.model, baseUrl: config.baseUrl, timeoutMs: config.timeoutMs });
    }
    case 'huggingface-api': {
      const apiKey = config.apiKey || process.env.HUGGINGFACE_API_KEY || process.env.HF_TOKEN;
      if (!apiKey) return new HashEmbeddingProvider(config.dimensions);
      return new HuggingFaceApiEmbeddingProvider({ apiKey, model: config.model, timeoutMs: config.timeoutMs });
    }
    case 'huggingface-local':
      return new HuggingFaceLocalEmbeddingProvider({ model: config.model });
    case 'ollama':
      return new OllamaEmbeddingProvider({ model: config.model, baseUrl: config.baseUrl, timeoutMs: config.timeoutMs });
    case 'hash':
    default:
      return new HashEmbeddingProvider(config.dimensions);
  }
}

/**
 * Resolve a provider and verify it works, falling back to the deterministic
 * hash provider if the selected backend is unreachable. This is what the RAG
 * engine calls at startup so retrieval never hard-fails.
 */
export async function resolveEmbeddingProvider(
  config: EmbeddingProviderConfig = {},
): Promise<{ provider: EmbeddingProvider; fallback: boolean; message: string }> {
  const provider = createEmbeddingProvider(config);
  if (provider.id === 'hash') {
    return { provider, fallback: false, message: await provider.healthCheck().then((h) => h.message) };
  }
  const health = await provider.healthCheck().catch((err) => ({ ok: false, message: String(err) }));
  if (health.ok) return { provider, fallback: false, message: health.message };

  const hash = new HashEmbeddingProvider(config.dimensions);
  return {
    provider: hash,
    fallback: true,
    message: `${provider.id} unavailable (${health.message}); using deterministic hash embeddings`,
  };
}

// =============================================================================
// Text chunking
// =============================================================================

export interface ChunkOptions {
  /** Target chunk size in characters (default 1000). */
  chunkSize?: number;
  /** Overlap between consecutive chunks in characters (default 150). */
  overlap?: number;
  /** Hard cap on chunk count per document (default 2000). */
  maxChunks?: number;
}

export interface TextChunk {
  index: number;
  text: string;
  start: number;
  end: number;
}

/**
 * Split text into overlapping chunks on paragraph/sentence boundaries so
 * embeddings stay coherent. Falls back to a hard character split for inputs
 * with no natural breaks (e.g. minified code).
 */
export function chunkText(text: string, options: ChunkOptions = {}): TextChunk[] {
  const chunkSize = Math.max(100, options.chunkSize ?? 1000);
  const overlap = Math.min(Math.max(0, options.overlap ?? 150), chunkSize - 1);
  const maxChunks = options.maxChunks ?? 2000;

  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const chunks: TextChunk[] = [];
  let start = 0;

  while (start < normalized.length && chunks.length < maxChunks) {
    let end = Math.min(start + chunkSize, normalized.length);

    if (end < normalized.length) {
      // Prefer to break at a paragraph, then a sentence, then whitespace.
      const window = normalized.slice(start, end);
      const breakAt = lastBreak(window);
      if (breakAt > chunkSize * 0.4) end = start + breakAt;
    }

    const slice = normalized.slice(start, end).trim();
    if (slice.length > 0) {
      chunks.push({ index: chunks.length, text: slice, start, end });
    }

    if (end >= normalized.length) break;
    start = Math.max(end - overlap, start + 1);
  }

  return chunks;
}

function lastBreak(window: string): number {
  const paragraph = window.lastIndexOf('\n\n');
  if (paragraph > 0) return paragraph + 2;
  const sentence = Math.max(window.lastIndexOf('. '), window.lastIndexOf('? '), window.lastIndexOf('! '));
  if (sentence > 0) return sentence + 2;
  const line = window.lastIndexOf('\n');
  if (line > 0) return line + 1;
  const space = window.lastIndexOf(' ');
  if (space > 0) return space + 1;
  return -1;
}
