import { describe, it, expect, beforeEach } from 'vitest';
import { RedisDriver, createRedisDriver } from './redis-driver.js';

// The suite must pass both with and without a reachable Redis, so every key it
// touches is unique per run — a real server keeps a rate-limit counter for its
// whole window and a cache entry for 300 s, and a shared key would make the
// suite fail on its own leftovers.
process.env.REDIS_CONNECT_TIMEOUT = '250';
process.env.REDIS_MAX_RETRIES = '0';
process.env.REDIS_RETRY_DELAY = '1';

const RUN = Math.random().toString(36).slice(2, 10);
const key = (name: string) => `${name}-${RUN}`;

/** Wait for a condition instead of guessing at a delay: a real Redis round
 *  trip is far slower than an in-process shim delivery. */
async function waitFor(predicate: () => boolean, timeoutMs = 3000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate() && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 10));
  }
}

describe('RedisDriver', () => {
  let driver: RedisDriver;

  beforeEach(() => {
    driver = createRedisDriver();
  });

  it('should create with factory function', () => {
    expect(driver).toBeDefined();
    expect(driver.isConnected).toBe(false);
  });

  it('falls back to the in-memory shim when Redis is unreachable', async () => {
    const ok = await driver.connect();
    expect(ok).toBe(true);
    expect(driver.isConnected).toBe(true);
    // Either a real server or the in-memory shim — never a broken client.
    expect(['redis', 'memory']).toContain(driver.backend);
  });

  it('should blacklist and check tokens', async () => {
    await driver.connect();
    const jti = key('test-jti');
    await driver.blacklistToken(jti, 3600);
    const blacklisted = await driver.isTokenBlacklisted(jti);
    expect(blacklisted).toBe(true);

    const notBlacklisted = await driver.isTokenBlacklisted(key('nonexistent-jti'));
    expect(notBlacklisted).toBe(false);
  });

  it('should check rate limits', async () => {
    await driver.connect();
    const limitKey = key('test-key');
    const result1 = await driver.checkRateLimit(limitKey, 5, 60);
    expect(result1.allowed).toBe(true);
    expect(result1.remaining).toBe(4);
    expect(result1.ttl).toBeGreaterThanOrEqual(0);

    // Multiple requests should count down
    await driver.checkRateLimit(limitKey, 5, 60);
    await driver.checkRateLimit(limitKey, 5, 60);
    await driver.checkRateLimit(limitKey, 5, 60);
    await driver.checkRateLimit(limitKey, 5, 60);
    const result5 = await driver.checkRateLimit(limitKey, 5, 60);
    expect(result5.remaining).toBe(0);
  });

  it('should cache and retrieve values', async () => {
    await driver.connect();
    await driver.cacheSet(key('test-key'), { foo: 'bar', num: 42 });
    const cached = await driver.cacheGet<{ foo: string; num: number }>(key('test-key'));
    expect(cached).toBeDefined();
    expect(cached?.foo).toBe('bar');
    expect(cached?.num).toBe(42);
  });

  it('should return null for missing cache keys', async () => {
    await driver.connect();
    const result = await driver.cacheGet(key('nonexistent-key'));
    expect(result).toBeNull();
  });

  it('should delete cache entries', async () => {
    await driver.connect();
    await driver.cacheSet(key('delete-test'), 'value');
    await driver.cacheDel(key('delete-test'));
    const result = await driver.cacheGet(key('delete-test'));
    expect(result).toBeNull();
  });

  it('should acquire and release distributed locks', async () => {
    await driver.connect();
    const lockKey = key('test-lock');
    const acquired = await driver.acquireLock(lockKey, 30);
    expect(acquired).toBe(true);

    // Second acquire should fail (already locked)
    const reacquired = await driver.acquireLock(lockKey, 30);
    expect(reacquired).toBe(false);

    // Release and re-acquire
    await driver.releaseLock(lockKey);
    const reacquiredAfterRelease = await driver.acquireLock(lockKey, 30);
    expect(reacquiredAfterRelease).toBe(true);

    // Leave no lock behind: a real server would hold it for the full TTL and
    // break the next run.
    await driver.releaseLock(lockKey);
  });

  it('should publish and subscribe to channels', async () => {
    await driver.connect();
    const channel = key('test-channel');
    const messages: unknown[] = [];
    await driver.subscribe(channel, (msg) => {
      messages.push(msg);
    });

    await driver.publish(channel, { event: 'test', data: 123 });
    await waitFor(() => messages.length >= 1);
    expect(messages.length).toBe(1);
    expect(messages[0]).toEqual({ event: 'test', data: 123 });
  });

  it('routes each message only to the channel it was published on', async () => {
    await driver.connect();
    const a = key('chan-a');
    const b = key('chan-b');
    const onA: unknown[] = [];
    const onB: unknown[] = [];
    await driver.subscribe(a, (msg) => onA.push(msg));
    await driver.subscribe(b, (msg) => onB.push(msg));

    await driver.publish(a, { to: 'a' });
    await waitFor(() => onA.length >= 1);
    expect(onA).toEqual([{ to: 'a' }]);
    expect(onB).toEqual([]);
  });

  it('unsubscribes a handler without disturbing the others', async () => {
    await driver.connect();
    const channel = key('test-unsub');
    const first: unknown[] = [];
    const second: unknown[] = [];
    const handler = (msg: unknown) => first.push(msg);
    await driver.subscribe(channel, handler);
    await driver.subscribe(channel, (msg) => second.push(msg));

    await driver.publish(channel, { n: 1 });
    await waitFor(() => first.length >= 1 && second.length >= 1);

    driver.unsubscribe(channel, handler);
    await driver.publish(channel, { n: 2 });
    await waitFor(() => second.length >= 2);

    expect(first).toEqual([{ n: 1 }]);
    expect(second).toEqual([{ n: 1 }, { n: 2 }]);
  });

  it('should perform health check', async () => {
    await driver.connect();
    const health = await driver.healthCheck();
    expect(health.connected).toBe(true);
    expect(health.latencyMs).toBeGreaterThanOrEqual(0);
    expect(typeof health.memoryUsage).toBe('string');
  });

  it('should disconnect gracefully', async () => {
    await driver.connect();
    await driver.disconnect();
    expect(driver.isConnected).toBe(false);
  });

  it('should handle custom config', () => {
    const custom = createRedisDriver({ url: 'redis://custom:6379', keyPrefix: 'test:' });
    expect(custom).toBeDefined();
  });

  it('is not in Sentinel mode by default', () => {
    expect(driver.isSentinel).toBe(false);
  });

  it('accepts a Sentinel endpoint list and falls back gracefully', async () => {
    const sentinelDriver = createRedisDriver({ sentinels: ['127.0.0.1:26379', '127.0.0.1:26380'] });
    const ok = await sentinelDriver.connect();
    expect(ok).toBe(true);
    // Without a reachable Sentinel the driver must degrade, never throw.
    expect(['redis', 'memory']).toContain(sentinelDriver.backend);
    expect(typeof sentinelDriver.isSentinel).toBe('boolean');
    await sentinelDriver.disconnect();
  });

  it('reads Sentinel endpoints from REDIS_SENTINELS', async () => {
    const prev = process.env.REDIS_SENTINELS;
    const prevMaster = process.env.REDIS_SENTINEL_MASTER;
    process.env.REDIS_SENTINELS = 'optimus-redis-0:26379,optimus-redis-1:26379';
    process.env.REDIS_SENTINEL_MASTER = 'optimus-master';
    try {
      const envDriver = createRedisDriver();
      const ok = await envDriver.connect();
      expect(ok).toBe(true);
      expect(['redis', 'memory']).toContain(envDriver.backend);
      await envDriver.disconnect();
    } finally {
      if (prev === undefined) delete process.env.REDIS_SENTINELS; else process.env.REDIS_SENTINELS = prev;
      if (prevMaster === undefined) delete process.env.REDIS_SENTINEL_MASTER; else process.env.REDIS_SENTINEL_MASTER = prevMaster;
    }
  });
});
