/**
 * Retrieval latency primitives.
 *
 * Two ideas do most of the work in a fast retrieval path:
 *
 *   1. A bounded, TTL'd LRU cache with hit/miss accounting — so the expensive
 *      stages (embedding round-trips, ANN scans, rerank calls) are skipped for
 *      repeated work instead of merely made faster.
 *   2. Single-flight (request coalescing) — N concurrent identical queries
 *      become ONE in-flight computation whose result is shared. Without it a
 *      burst of the same query (a chat turn retried, several agents asking the
 *      same thing) multiplies embedding cost and latency by N.
 *
 * Both are small and dependency-free so they can be unit-tested with fake
 * clocks and deterministic assertions.
 */

// =============================================================================
// Cache statistics
// =============================================================================

export interface CacheStats {
  hits: number;
  misses: number;
  evictions: number;
  expirations: number;
  size: number;
  maxEntries: number;
  /** hits / (hits + misses); 0 when nothing has been looked up yet. */
  hitRate: number;
}

export interface CacheOptions {
  maxEntries?: number;
  /** Entry lifetime in ms. 0 or undefined disables expiry. */
  ttlMs?: number;
  /** Injectable clock, for tests. */
  now?: () => number;
}

// =============================================================================
// TtlLruCache
// =============================================================================

interface Entry<V> {
  value: V;
  /** Absolute expiry in ms, or 0 for "never". */
  expiresAt: number;
}

/**
 * A bounded LRU cache with optional TTL expiry and observable statistics.
 *
 * Eviction is by least-recently-used order, maintained with Map insertion
 * order (a `get` re-inserts the key). Expiry is lazy — checked on read and on
 * insert — so there is no timer to clean up or keep a process alive.
 */
export class TtlLruCache<K, V> {
  private entries = new Map<K, Entry<V>>();
  private readonly maxEntries: number;
  private readonly ttlMs: number;
  private readonly now: () => number;

  private hits = 0;
  private misses = 0;
  private evictions = 0;
  private expirations = 0;

  constructor(options: CacheOptions = {}) {
    this.maxEntries = Math.max(1, options.maxEntries ?? 500);
    this.ttlMs = Math.max(0, options.ttlMs ?? 0);
    this.now = options.now ?? (() => Date.now());
  }

  get size(): number {
    return this.entries.size;
  }

  get(key: K): V | undefined {
    const entry = this.entries.get(key);
    if (!entry) {
      this.misses += 1;
      return undefined;
    }
    if (entry.expiresAt !== 0 && entry.expiresAt <= this.now()) {
      this.entries.delete(key);
      this.expirations += 1;
      this.misses += 1;
      return undefined;
    }
    // Refresh recency: delete + re-insert moves the key to the MRU end.
    this.entries.delete(key);
    this.entries.set(key, entry);
    this.hits += 1;
    return entry.value;
  }

  has(key: K): boolean {
    const entry = this.entries.get(key);
    if (!entry) return false;
    if (entry.expiresAt !== 0 && entry.expiresAt <= this.now()) {
      this.entries.delete(key);
      this.expirations += 1;
      return false;
    }
    return true;
  }

  set(key: K, value: V): void {
    // Delete first so the re-insert lands at the MRU end rather than refreshing
    // an existing position.
    this.entries.delete(key);
    this.entries.set(key, {
      value,
      expiresAt: this.ttlMs === 0 ? 0 : this.now() + this.ttlMs,
    });
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next();
      if (oldest.done) break;
      this.entries.delete(oldest.value);
      this.evictions += 1;
    }
  }

  delete(key: K): boolean {
    return this.entries.delete(key);
  }

  clear(): void {
    this.entries.clear();
  }

  /**
   * Drop every entry. Used to invalidate derived results when the underlying
   * corpus changes; the counters are deliberately preserved so hit-rate
   * statistics stay meaningful across a reindex.
   */
  invalidate(): number {
    const dropped = this.entries.size;
    this.entries.clear();
    return dropped;
  }

  peek(key: K): V | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt !== 0 && entry.expiresAt <= this.now()) return undefined;
    return entry.value;
  }

  getStats(): CacheStats {
    const lookups = this.hits + this.misses;
    return {
      hits: this.hits,
      misses: this.misses,
      evictions: this.evictions,
      expirations: this.expirations,
      size: this.entries.size,
      maxEntries: this.maxEntries,
      hitRate: lookups === 0 ? 0 : this.hits / lookups,
    };
  }
}

// =============================================================================
// Single-flight
// =============================================================================

export interface SingleFlightStats {
  /** Calls that started real work. */
  started: number;
  /** Calls that joined work already in flight. */
  coalesced: number;
  /** Coalesced / (coalesced + started). */
  coalescedRatio: number;
}

/**
 * De-duplicates concurrent work by key.
 *
 * While a promise for a key is in flight, every further call with that key
 * returns the *same* promise. The entry is dropped as soon as it settles, so a
 * failure is never cached and the next caller retries cleanly.
 */
export class SingleFlight<K, V> {
  private inFlight = new Map<K, Promise<V>>();
  private started = 0;
  private coalesced = 0;

  get size(): number {
    return this.inFlight.size;
  }

  run(key: K, task: () => Promise<V>): Promise<V> {
    const existing = this.inFlight.get(key);
    if (existing) {
      this.coalesced += 1;
      return existing;
    }
    this.started += 1;
    // Wrap so the map entry is removed on both fulfilment and rejection.
    const promise = (async () => task())().finally(() => {
      this.inFlight.delete(key);
    });
    this.inFlight.set(key, promise);
    return promise;
  }

  getStats(): SingleFlightStats {
    const total = this.started + this.coalesced;
    return {
      started: this.started,
      coalesced: this.coalesced,
      coalescedRatio: total === 0 ? 0 : this.coalesced / total,
    };
  }
}

// =============================================================================
// Helpers
// =============================================================================

/**
 * Normalise a query so trivially different spellings share a cache entry.
 * Case, surrounding whitespace and collapsed internal whitespace only — not
 * stemming, which would change retrieval semantics.
 */
export function normalizeQuery(query: string): string {
  return query.trim().toLowerCase().replace(/\s+/g, ' ');
}

/** Short, stable, collision-resistant key for arbitrary text (FNV-1a 64-bit). */
export function hashText(text: string): string {
  // FNV-1a over UTF-16 code units, combined as two 32-bit halves.
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return ((h1 >>> 0).toString(36) + (h2 >>> 0).toString(36));
}
