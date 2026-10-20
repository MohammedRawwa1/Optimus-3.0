/**
 * Cache — LLM response caching and prompt optimisation.
 *
 * Two layers, both backed by the `RedisDriver` (real Redis when available,
 * in-process Map otherwise):
 *
 *  - `ResponseCache` keys a completion by a stable hash of its request
 *    (model + messages + tools + sampling params) so repeated prompts — retries,
 *    eval re-runs, identical tool loops — are served without a provider call.
 *  - `SemanticCache` additionally keys on a normalised prompt so trivially
 *    different phrasings (whitespace, case) still hit.
 *
 * Both report hit/miss stats and estimated tokens saved.
 */

import { createHash } from 'node:crypto';
import { RedisDriver, createRedisDriver } from './drivers/redis-driver.js';
import type { LLMRequest } from './providers.js';

export interface CacheStats {
  hits: number;
  misses: number;
  sets: number;
  evictions: number;
  estimatedTokensSaved: number;
}

export interface ResponseCacheOptions {
  driver?: RedisDriver;
  /** Default TTL in seconds. Default 3600. */
  ttlSeconds?: number;
  /** Max in-process entries when the driver is a memory fallback. */
  maxEntries?: number;
}

export interface CacheLookup<T> {
  hit: boolean;
  value?: T;
}

/** Stable cache key for an LLM request. */
export function requestCacheKey(request: LLMRequest, namespace = 'llm'): string {
  const canonical = {
    model: request.model,
    temperature: request.temperature ?? null,
    maxTokens: request.maxTokens ?? null,
    tools: (request.tools ?? []).map((t) => ({ name: t.function.name, params: t.function.parameters ?? null })).sort((a, b) => a.name.localeCompare(b.name)),
    messages: request.messages.map((m) => ({
      role: m.role,
      content: m.content,
      toolCalls: m.toolCalls?.map((tc) => ({ name: tc.function.name, args: tc.function.arguments })),
      toolCallId: m.toolCallId ?? null,
    })),
  };
  const hash = createHash('sha256').update(JSON.stringify(canonical)).digest('hex').slice(0, 32);
  return `${namespace}:${hash}`;
}

export class ResponseCache {
  private driver: RedisDriver;
  private ttlSeconds: number;
  private maxEntries: number;
  private stats: CacheStats = { hits: 0, misses: 0, sets: 0, evictions: 0, estimatedTokensSaved: 0 };
  /** Local LRU order for the memory fallback. */
  private order: string[] = [];

  constructor(options: ResponseCacheOptions = {}) {
    this.driver = options.driver ?? createRedisDriver();
    this.ttlSeconds = options.ttlSeconds ?? parseInt(process.env.OPTIMUS_CACHE_TTL || '3600', 10);
    this.maxEntries = options.maxEntries ?? parseInt(process.env.OPTIMUS_CACHE_MAX_ENTRIES || '1000', 10);
  }

  getStats(): CacheStats {
    return { ...this.stats };
  }

  resetStats(): void {
    this.stats = { hits: 0, misses: 0, sets: 0, evictions: 0, estimatedTokensSaved: 0 };
  }

  async get<T>(key: string): Promise<CacheLookup<T>> {
    const value = await this.driver.cacheGet<T>(key);
    if (value === null || value === undefined) {
      this.stats.misses += 1;
      return { hit: false };
    }
    this.stats.hits += 1;
    return { hit: true, value };
  }

  async set<T>(key: string, value: T, ttlSeconds?: number): Promise<void> {
    await this.driver.cacheSet(key, value, ttlSeconds ?? this.ttlSeconds);
    this.stats.sets += 1;
    this.trackKey(key);
  }

  async delete(key: string): Promise<void> {
    await this.driver.cacheDel(key);
  }

  /** Look up an LLM response by request, counting tokens saved on a hit. */
  async getResponse(request: LLMRequest): Promise<CacheLookup<string>> {
    const key = requestCacheKey(request);
    const lookup = await this.get<string>(key);
    if (lookup.hit && typeof lookup.value === 'string') {
      // A hit avoids re-sending the prompt and regenerating the completion.
      this.stats.estimatedTokensSaved += estimateRequestTokens(request) + Math.ceil(lookup.value.length / 4);
    }
    return lookup;
  }

  async setResponse(request: LLMRequest, content: string, ttlSeconds?: number): Promise<void> {
    await this.set(requestCacheKey(request), content, ttlSeconds);
  }

  /** Get a cached response or produce and cache one. */
  async getOrCompute(
    request: LLMRequest,
    compute: () => Promise<string>,
    ttlSeconds?: number,
  ): Promise<{ content: string; cached: boolean }> {
    const lookup = await this.getResponse(request);
    if (lookup.hit && lookup.value !== undefined) {
      return { content: lookup.value, cached: true };
    }
    const content = await compute();
    await this.setResponse(request, content, ttlSeconds);
    return { content, cached: false };
  }

  private trackKey(key: string): void {
    // Bound the in-process fallback's size with a simple FIFO.
    if (!this.driver.isConnected || this.maxEntries <= 0) return;
    const idx = this.order.indexOf(key);
    if (idx >= 0) this.order.splice(idx, 1);
    this.order.push(key);
    while (this.order.length > this.maxEntries) {
      const oldest = this.order.shift();
      if (oldest) {
        void this.driver.cacheDel(oldest);
        this.stats.evictions += 1;
      }
    }
  }
}

// =============================================================================
// Semantic cache
// =============================================================================

export interface SemanticCacheOptions extends ResponseCacheOptions {
  /** Extra keys that should invalidate a cached answer. */
  salt?: string;
}

/** Normalise a prompt so trivially different phrasings share a cache entry. */
export function normalizePrompt(prompt: string): string {
  return prompt.toLowerCase().replace(/\s+/g, ' ').trim();
}

export function semanticCacheKey(prompt: string, salt = 'semantic'): string {
  const hash = createHash('sha256').update(`${salt}::${normalizePrompt(prompt)}`).digest('hex').slice(0, 32);
  return `${salt}:${hash}`;
}

export class SemanticCache {
  private cache: ResponseCache;
  private salt: string;

  constructor(options: SemanticCacheOptions = {}) {
    this.cache = new ResponseCache(options);
    this.salt = options.salt ?? 'semantic';
  }

  getStats(): CacheStats {
    return this.cache.getStats();
  }

  async get(prompt: string): Promise<CacheLookup<string>> {
    return this.cache.get<string>(semanticCacheKey(prompt, this.salt));
  }

  async set(prompt: string, answer: string, ttlSeconds?: number): Promise<void> {
    await this.cache.set(semanticCacheKey(prompt, this.salt), answer, ttlSeconds);
  }

  async getOrCompute(prompt: string, compute: () => Promise<string>, ttlSeconds?: number): Promise<{ content: string; cached: boolean }> {
    const lookup = await this.get(prompt);
    if (lookup.hit && lookup.value !== undefined) return { content: lookup.value, cached: true };
    const content = await compute();
    await this.set(prompt, content, ttlSeconds);
    return { content, cached: false };
  }
}

function estimateRequestTokens(request: LLMRequest): number {
  let chars = 0;
  for (const m of request.messages) {
    chars += m.content.length;
    if (m.toolCalls) for (const tc of m.toolCalls) chars += tc.function.name.length + tc.function.arguments.length;
  }
  return Math.ceil(chars / 4);
}

export function createResponseCache(options?: ResponseCacheOptions): ResponseCache {
  return new ResponseCache(options);
}

export function createSemanticCache(options?: SemanticCacheOptions): SemanticCache {
  return new SemanticCache(options);
}
