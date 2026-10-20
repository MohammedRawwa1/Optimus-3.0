import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { DiskCache } from '@optimus/second-brain';
import { WebToolsInfrastructure } from './web-tools.js';

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'optimus-web-cache-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** The cache accessors are private; reach them the way the search path does. */
type CacheAccess = {
  getFromCache<T>(key: string): T | null;
  setCache(key: string, data: unknown): void;
};

describe('WebToolsInfrastructure disk cache tier', () => {
  it('persists an entry so a second instance sees it without a refetch', () => {
    const first = new WebToolsInfrastructure(undefined, 300_000, { disk: new DiskCache<unknown>({ dir, namespace: 'web', ttlMs: 600_000 }) });
    (first as unknown as CacheAccess).setCache('page:https://example.com/a', { url: 'https://example.com/a', text: 'body' });

    expect(readdirSync(dir)).toHaveLength(1); // hashed key, not the raw one

    const second = new WebToolsInfrastructure(undefined, 300_000, { disk: new DiskCache<unknown>({ dir, namespace: 'web', ttlMs: 600_000 }) });
    const hit = (second as unknown as CacheAccess).getFromCache<{ url: string; text: string }>('page:https://example.com/a');
    expect(hit).toEqual({ url: 'https://example.com/a', text: 'body' });
  });

  it('does not keep an entry past the in-memory TTL when the disk tier is absent', () => {
    const infra = new WebToolsInfrastructure(undefined, -1, { disk: null }); // any entry is already expired
    (infra as unknown as CacheAccess).setCache('page:https://example.com/b', { text: 'body' });
    expect((infra as unknown as CacheAccess).getFromCache('page:https://example.com/b')).toBeNull();
    expect(infra.getStats().disk).toBeNull();
  });

  it('reports disk statistics alongside the memory cache', () => {
    const infra = new WebToolsInfrastructure(undefined, 300_000, { disk: new DiskCache<unknown>({ dir, namespace: 'web', ttlMs: 600_000 }) });
    (infra as unknown as CacheAccess).setCache('search:{"query":"x"}', [{ title: 't', snippet: 's' }]);

    const stats = infra.getStats();
    expect(stats.disk).not.toBeNull();
    expect(stats.disk).toMatchObject({ sets: 1, degraded: false });
    expect(stats.cacheSize).toBe(1);
  });

  it('clearCache empties the memory tier and the disk tier', () => {
    const infra = new WebToolsInfrastructure(undefined, 300_000, { disk: new DiskCache<unknown>({ dir, namespace: 'web', ttlMs: 600_000 }) });
    (infra as unknown as CacheAccess).setCache('page:https://example.com/c', { text: 'body' });

    infra.clearCache();
    expect(infra.getStats().cacheSize).toBe(0);
    expect(readdirSync(dir)).toHaveLength(0);
  });

  it('leaves the disk tier off by default under a test runner', () => {
    const infra = new WebToolsInfrastructure();
    expect(infra.getStats().disk).toBeNull();
  });

  it('scopes its files under the web namespace so another tier cannot collide', () => {
    const disk = new DiskCache<unknown>({ dir, namespace: 'web', ttlMs: 600_000 });
    const infra = new WebToolsInfrastructure(undefined, 300_000, { disk });
    (infra as unknown as CacheAccess).setCache('page:https://example.com/d', { text: 'body' });

    const other = new DiskCache<unknown>({ dir, namespace: 'content', ttlMs: 600_000 });
    expect(other.size).toBe(0);
    expect(disk.size).toBe(1);
  });
});
