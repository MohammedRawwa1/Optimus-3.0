/**
 * Disk cache — a content-addressed, TTL'd, LRU-bounded cache that survives a
 * restart.
 *
 * The in-process and Redis
 * caches elsewhere in Optimus cover the hot path; this one covers the cold
 * path that matters for a local-first system: the same web query, page body or
 * document extraction re-fetched after a restart, or repeated by a second
 * worker that shares no memory with the first.
 *
 * The behaviour worth stating explicitly:
 *
 *   - Keys are **SHA-256 of the request payload**, so any input shape (a query
 *     string, a canonical JSON blob) maps to one file name with no escaping.
 *   - The index tracks an insertion/read time per key; `sweep()` drops entries
 *     past the TTL, then evicts the least-recently-used entries above the
 *     entry cap — and counts both as evictions.
 *   - An unwritable directory **degrades to memory-only** instead of throwing
 *     at import time, so a read-only mount never breaks the process.
 */

import { createHash } from 'node:crypto';
import {
  mkdirSync,
  readFileSync,
  writeFileSync,
  renameSync,
  unlinkSync,
  readdirSync,
  type Dirent,
} from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

/** SHA-256 hex of any payload — the cache key used on disk. */
export function cacheKey(payload: string): string {
  return createHash('sha256').update(payload).digest('hex');
}

export interface DiskCacheStats {
  hits: number;
  misses: number;
  sets: number;
  evictions: number;
  expirations: number;
  deletes: number;
  errors: number;
  size: number;
  maxEntries: number;
  /** True when the directory was unusable and the cache is memory-only. */
  degraded: boolean;
  dir: string;
}

export interface DiskCacheEntry<T> {
  key: string;
  createdAt: number;
  value: T;
}

export interface DiskCacheOptions {
  /** Directory for cache files. Created on construction when missing. */
  dir: string;
  /** Namespace prefix for file names, e.g. 'search' or 'content'. */
  namespace?: string;
  /** Entry cap for the LRU sweep. Default 1000. */
  maxEntries?: number;
  /** Entry lifetime in ms. 0/undefined disables expiry. */
  ttlMs?: number;
  /** Injectable clock, for tests. */
  now?: () => number;
}

export interface DiskCacheLookup<T> {
  hit: boolean;
  value?: T;
}

export class DiskCache<T = unknown> {
  readonly dir: string;
  readonly namespace: string;
  private maxEntries: number;
  private ttlMs: number;
  private now: () => number;
  private degraded = false;
  private index = new Map<string, number>(); // key -> last-touched epoch ms
  private memory = new Map<string, DiskCacheEntry<T>>(); // fallback + fast path
  private stats = { hits: 0, misses: 0, sets: 0, evictions: 0, expirations: 0, deletes: 0, errors: 0 };

  constructor(options: DiskCacheOptions) {
    this.dir = options.dir;
    this.namespace = options.namespace ?? 'cache';
    this.maxEntries = Math.max(0, options.maxEntries ?? 1000);
    this.ttlMs = Math.max(0, options.ttlMs ?? 0);
    this.now = options.now ?? Date.now;

    try {
      mkdirSync(this.dir, { recursive: true });
    } catch {
      this.degraded = true;
      this.stats.errors += 1;
    }

    if (!this.degraded) this.loadIndex();
  }

  getStats(): DiskCacheStats {
    return {
      ...this.stats,
      size: this.memory.size,
      maxEntries: this.maxEntries,
      degraded: this.degraded,
      dir: this.dir,
    };
  }

  get size(): number {
    return this.memory.size;
  }

  has(key: string): boolean {
    return this.peek(key) !== undefined;
  }

  /** Read an entry, honouring the TTL. Missing/expired entries count as misses. */
  get(key: string): DiskCacheLookup<T> {
    const value = this.readEntry(key);
    if (value === undefined) {
      this.stats.misses += 1;
      return { hit: false };
    }
    this.index.set(key, this.now());
    this.stats.hits += 1;
    return { hit: true, value };
  }

  /** Read without counting a hit/miss (used by sweeps and introspection). */
  peek(key: string): T | undefined {
    return this.readEntry(key);
  }

  set(key: string, value: T): void {
    const entry: DiskCacheEntry<T> = { key, createdAt: this.now(), value };
    this.memory.set(key, entry);
    this.index.set(key, this.now());
    this.stats.sets += 1;

    if (this.degraded) return;
    const target = this.pathFor(key);
    const tmp = `${target}.${process.pid}.tmp`;
    try {
      writeFileSync(tmp, JSON.stringify(entry), 'utf8');
      renameSync(tmp, target);
    } catch {
      this.stats.errors += 1;
      try {
        unlinkSync(tmp);
      } catch {
        /* best effort */
      }
    }
  }

  /** Get-or-compute, coalescing via a synchronous compute function. */
  getOrCompute(key: string, compute: () => T): { value: T; cached: boolean } {
    const lookup = this.get(key);
    if (lookup.hit && lookup.value !== undefined) return { value: lookup.value, cached: true };
    const value = compute();
    this.set(key, value);
    return { value, cached: false };
  }

  delete(key: string): boolean {
    const existed = this.memory.delete(key) || this.index.has(key);
    this.index.delete(key);
    if (existed) this.stats.deletes += 1;
    if (!this.degraded) {
      try {
        unlinkSync(this.pathFor(key));
      } catch {
        /* already gone */
      }
    }
    return existed;
  }

  clear(): void {
    this.memory.clear();
    this.index.clear();
    if (this.degraded) return;
    for (const key of this.diskKeys()) {
      try {
        unlinkSync(this.pathFor(key));
      } catch {
        this.stats.errors += 1;
      }
    }
  }

  /**
   * Drop TTL-expired entries, then evict least-recently-used entries above the
   * entry cap. Both are counted as evictions.
   */
  sweep(): { expired: number; evicted: number } {
    const now = this.now();
    let expired = 0;
    let evicted = 0;

    for (const [key, touched] of [...this.index.entries()]) {
      const value = this.peek(key);
      // peek() reaps a TTL-expired entry and drops it from the index. It was
      // already counted by dropExpired() — count it here only, not twice.
      if (!this.index.has(key)) {
        expired += 1;
        continue;
      }
      if (value === undefined) {
        // The backing file disappeared without going through dropExpired().
        this.index.delete(key);
        this.memory.delete(key);
        this.stats.expirations += 1;
        this.stats.evictions += 1;
        expired += 1;
        continue;
      }
      if (this.ttlMs > 0 && now - touched > this.ttlMs) {
        this.dropExpired(key);
        expired += 1;
      }
    }

    if (this.maxEntries > 0 && this.index.size > this.maxEntries) {
      const excess = this.index.size - this.maxEntries;
      const oldest = [...this.index.entries()].sort((a, b) => a[1] - b[1]).slice(0, excess);
      for (const [key] of oldest) {
        this.delete(key);
        this.stats.evictions += 1;
        evicted += 1;
      }
    }

    return { expired, evicted };
  }

  // ---------------------------------------------------------------------------
  // Internals
  // ---------------------------------------------------------------------------

  /** `<dir>/<namespace>-<key>.cache` — the namespace keeps tiers separable. */
  private pathFor(key: string): string {
    return join(this.dir, `${this.namespace}-${key}.cache`);
  }

  private diskKeys(): string[] {
    if (this.degraded) return [];
    try {
      const entries: Dirent[] = readdirSync(this.dir, { withFileTypes: true });
      const prefix = `${this.namespace}-`;
      return entries
        .filter((e) => e.isFile() && e.name.startsWith(prefix) && e.name.endsWith('.cache'))
        .map((e) => e.name.slice(prefix.length, e.name.length - '.cache'.length));
    } catch {
      return [];
    }
  }

  /** Rebuild the in-memory view (index + values) from disk on construction. */
  private loadIndex(): void {
    const now = this.now();
    for (const key of this.diskKeys()) {
      const value = this.readEntry(key, now);
      if (value === undefined) continue;
      this.index.set(key, now);
    }
  }

  /**
   * Read from memory, falling back to disk. Returns undefined when the entry is
   * absent — or was past its TTL, in which case it is reaped and counted.
   */
  private readEntry(key: string, now = this.now()): T | undefined {
    const entry = this.memory.get(key);
    if (entry) {
      if (this.isExpired(entry, now)) {
        this.dropExpired(key);
        return undefined;
      }
      return entry.value;
    }
    if (this.degraded) return undefined;
    try {
      const raw = readFileSync(this.pathFor(key), 'utf8');
      const parsed = JSON.parse(raw) as DiskCacheEntry<T>;
      if (this.isExpired(parsed, now)) {
        this.dropExpired(key);
        return undefined;
      }
      this.memory.set(key, parsed);
      return parsed.value;
    } catch {
      return undefined;
    }
  }

  private isExpired(entry: DiskCacheEntry<T>, now: number): boolean {
    return this.ttlMs > 0 && now - entry.createdAt > this.ttlMs;
  }

  /** Reap one entry, counting it as both an expiration and an eviction. */
  private dropExpired(key: string): void {
    this.memory.delete(key);
    this.index.delete(key);
    this.stats.expirations += 1;
    this.stats.evictions += 1;
    if (this.degraded) return;
    try {
      unlinkSync(this.pathFor(key));
    } catch {
      /* already gone */
    }
  }
}

// =============================================================================
// Domain caches
// =============================================================================

export interface SearchResultLike {
  title: string;
  url?: string;
  snippet: string;
}

/**
 * Web-search result cache. Keys on the normalised query plus the provider name
 * so switching providers does not serve another engine's results.
 */
export class SearchCache extends DiskCache<SearchResultLike[]> {
  constructor(options: Omit<DiskCacheOptions, 'namespace'> & { namespace?: string }) {
    super({ namespace: 'search', maxEntries: 1000, ttlMs: 60 * 60 * 1000, ...options });
  }

  keyFor(query: string, provider: string): string {
    return cacheKey(`${provider}::${query.trim().toLowerCase().replace(/\s+/g, ' ')}`);
  }

  getResults(query: string, provider: string): SearchResultLike[] | undefined {
    return this.get(this.keyFor(query, provider)).value;
  }

  setResults(query: string, provider: string, results: SearchResultLike[]): void {
    this.set(this.keyFor(query, provider), results);
  }
}

/**
 * Fetched-page content cache — the expensive half of research, keyed by URL
 * *and* an extractor tag so a new extractor version does not serve stale text.
 */
export class ContentCache extends DiskCache<string> {
  constructor(options: Omit<DiskCacheOptions, 'namespace'> & { namespace?: string }) {
    super({ namespace: 'content', maxEntries: 500, ttlMs: 24 * 60 * 60 * 1000, ...options });
  }

  keyFor(url: string, extractor = 'default'): string {
    return cacheKey(`${extractor}::${url}`);
  }

  getContent(url: string, extractor = 'default'): string | undefined {
    return this.get(this.keyFor(url, extractor)).value;
  }

  setContent(url: string, content: string, extractor = 'default'): void {
    this.set(this.keyFor(url, extractor), content);
  }
}

export interface CacheTierStats {
  search: DiskCacheStats;
  content: DiskCacheStats;
}

/** Default cache root: `<OPTIMUS_DATA_DIR|~/.optimus>/cache`. */
export function defaultCacheDir(root?: string): string {
  const base = root ?? process.env.OPTIMUS_DATA_DIR ?? join(homedir(), '.optimus');
  return join(base, 'cache');
}
