import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, readdirSync, existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { DiskCache, SearchCache, ContentCache, cacheKey } from './disk-cache.js';

let dir: string;
let clock = 1_000_000;
const now = () => clock;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'optimus-disk-cache-'));
  clock = 1_000_000;
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('cacheKey', () => {
  it('is a deterministic SHA-256 hex digest', () => {
    expect(cacheKey('hello')).toBe(cacheKey('hello'));
    expect(cacheKey('hello')).toHaveLength(64);
    expect(cacheKey('hello')).toMatch(/^[0-9a-f]{64}$/);
    expect(cacheKey('hello')).not.toBe(cacheKey('hello '));
  });
});

describe('DiskCache', () => {
  it('writes an entry to disk and reads it back from a fresh instance', () => {
    const first = new DiskCache<string>({ dir, namespace: 'content', now });
    first.set(cacheKey('https://example.com'), '<html>body</html>');
    expect(readdirSync(dir)).toContain(`content-${cacheKey('https://example.com')}.cache`);

    const second = new DiskCache<string>({ dir, namespace: 'content', now });
    const lookup = second.get(cacheKey('https://example.com'));
    expect(lookup.hit).toBe(true);
    expect(lookup.value).toBe('<html>body</html>');
  });

  it('counts hits and misses separately from sets', () => {
    const cache = new DiskCache<number>({ dir, now });
    cache.set('k', 1);
    cache.get('k');
    cache.get('k');
    cache.get('missing');

    expect(cache.getStats()).toMatchObject({ sets: 1, hits: 2, misses: 1, size: 1 });
  });

  it('expires entries past the TTL and counts them as expirations', () => {
    const cache = new DiskCache<string>({ dir, ttlMs: 1000, now });
    cache.set('k', 'v');

    clock += 500;
    expect(cache.get('k').hit).toBe(true);

    clock += 2000;
    expect(cache.get('k').hit).toBe(false);
    expect(cache.peek('k')).toBeUndefined();
    // Reaping an expired entry is counted once, as both an expiration and an eviction.
    expect(cache.getStats()).toMatchObject({ expirations: 1, evictions: 1 });
    expect(cache.sweep()).toEqual({ expired: 0, evicted: 0 }); // no double counting
  });

  it('never serves an expired entry from the in-memory fast path', () => {
    const cache = new DiskCache<string>({ dir, ttlMs: 100, now });
    cache.set('k', 'v');
    expect(cache.get('k')).toEqual({ hit: true, value: 'v' });
    clock += 101;
    expect(cache.get('k')).toEqual({ hit: false });
  });

  it('sweep() drops TTL-expired entries and reports them', () => {
    const cache = new DiskCache<string>({ dir, ttlMs: 1000, now });
    cache.set('a', 'v');
    clock += 10;
    cache.set('b', 'v');
    clock += 5000;

    const swept = cache.sweep();
    expect(swept.expired).toBe(2);
    expect(cache.size).toBe(0);
    expect(cache.getStats().expirations).toBe(2);
  });

  it('evicts least-recently-used entries above maxEntries', () => {
    const cache = new DiskCache<string>({ dir, maxEntries: 2, now });
    cache.set('a', '1');
    clock += 1;
    cache.set('b', '2');
    clock += 1;
    cache.get('a'); // 'a' becomes most-recently-used
    clock += 1;
    cache.set('c', '3');

    const swept = cache.sweep();
    expect(swept.evicted).toBe(1);
    expect(cache.peek('a')).toBe('1');
    expect(cache.peek('c')).toBe('3');
    expect(cache.peek('b')).toBeUndefined();
    expect(existsSync(join(dir, `cache-${cacheKey('b')}.cache`))).toBe(false);
  });

  it('sweep() expires an untouched in-memory entry', () => {
    const cache = new DiskCache<string>({ dir, ttlMs: 100, now });
    cache.set('k', 'v');
    clock += 1000;
    expect(cache.sweep().expired).toBe(1);
    expect(cache.peek('k')).toBeUndefined();
    expect(cache.getStats()).toMatchObject({ expirations: 1, evictions: 1 });
  });

  it('has() does not disturb hit/miss accounting', () => {
    const cache = new DiskCache<string>({ dir, now });
    cache.set('k', 'v');
    expect(cache.has('k')).toBe(true);
    expect(cache.has('nope')).toBe(false);
    expect(cache.getStats()).toMatchObject({ hits: 0, misses: 0 });
  });

  it('deletes entries from memory and disk', () => {
    const cache = new DiskCache<string>({ dir, now });
    cache.set('k', 'v');
    expect(cache.delete('k')).toBe(true);
    expect(cache.delete('k')).toBe(false);
    expect(cache.getStats().deletes).toBe(1);
    expect(readdirSync(dir)).toHaveLength(0);
  });

  it('clear() removes everything for its namespace only', () => {
    const search = new SearchCache({ dir, now });
    const content = new ContentCache({ dir, now });
    search.setResults('q', 'searxng', [{ title: 't', snippet: 's' }]);
    content.setContent('https://example.com', 'body');

    search.clear();
    expect(search.size).toBe(0);
    expect(content.getContent('https://example.com')).toBe('body');
  });

  it('survives a corrupt cache file rather than throwing', () => {
    const key = cacheKey('q');
    writeFileSync(join(dir, `search-${key}.cache`), 'not json at all', 'utf8');
    const cache = new SearchCache({ dir, now });
    expect(cache.get(key)).toEqual({ hit: false });
  });

  it('degrades to memory-only when the directory cannot be created', () => {
    const blocker = join(dir, 'not-a-dir');
    writeFileSync(blocker, 'file', 'utf8'); // a file where a directory must be
    const cache = new DiskCache<string>({ dir: join(blocker, 'nested'), now });

    expect(cache.getStats().degraded).toBe(true);
    cache.set('k', 'v');
    expect(cache.get('k')).toEqual({ hit: true, value: 'v' });
    expect(cache.getStats().errors).toBeGreaterThan(0);
  });

  it('getOrCompute only computes on a miss', () => {
    const cache = new DiskCache<number>({ dir, now });
    let calls = 0;
    const compute = () => { calls += 1; return 42; };

    expect(cache.getOrCompute('k', compute)).toEqual({ value: 42, cached: false });
    expect(cache.getOrCompute('k', compute)).toEqual({ value: 42, cached: true });
    expect(calls).toBe(1);
  });

  it('namespaces do not collide on the same key', () => {
    const search = new SearchCache({ dir, now });
    const content = new ContentCache({ dir, now });
    const key = cacheKey('same-input');
    search.set(key, [{ title: 'a', snippet: 'b' }]);
    content.set(key, 'text');

    expect(search.get(key).value).toEqual([{ title: 'a', snippet: 'b' }]);
    expect(content.get(key).value).toBe('text');
  });
});

describe('SearchCache', () => {
  it('keys on the provider and a normalised query', () => {
    const cache = new SearchCache({ dir, now });
    cache.setResults('  Vector   Databases ', 'searxng', [{ title: 't', snippet: 's' }]);

    expect(cache.getResults('vector databases', 'searxng')).toEqual([{ title: 't', snippet: 's' }]);
    // A different engine must not serve another engine's results.
    expect(cache.getResults('vector databases', 'brave')).toBeUndefined();
  });

  it('defaults to a 1 hour TTL', () => {
    const cache = new SearchCache({ dir, now });
    expect(cache.getStats().maxEntries).toBe(1000);
    cache.setResults('q', 'p', []);
    clock += 59 * 60 * 1000;
    expect(cache.getResults('q', 'p')).toEqual([]);
    clock += 2 * 60 * 1000;
    expect(cache.getResults('q', 'p')).toBeUndefined();
  });
});

describe('ContentCache', () => {
  it('separates extractor versions', () => {
    const cache = new ContentCache({ dir, now });
    cache.setContent('https://example.com', 'v1 body', 'readability-1');
    cache.setContent('https://example.com', 'v2 body', 'readability-2');

    expect(cache.getContent('https://example.com', 'readability-1')).toBe('v1 body');
    expect(cache.getContent('https://example.com', 'readability-2')).toBe('v2 body');
    expect(cache.getContent('https://example.com')).toBeUndefined(); // 'default' tag is distinct
  });
});
