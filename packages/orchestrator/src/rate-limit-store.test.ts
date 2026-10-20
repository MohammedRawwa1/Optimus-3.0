import { describe, it, expect } from 'vitest';
import { RedisRateLimitStore, createRedisRateLimitStoreClass } from './rate-limit-store.js';
import { createRedisDriver } from './drivers/redis-driver.js';

/** Promise wrapper around the callback-style incr(). */
function incr(store: RedisRateLimitStore, key: string, timeWindow?: number, max?: number) {
  return new Promise<{ current: number; ttl: number }>((resolve, reject) => {
    store.incr(key, (err, res) => (err ? reject(err) : resolve(res!)), timeWindow, max);
  });
}

describe('RedisRateLimitStore', () => {
  it('increments the counter and reports ttl in milliseconds', async () => {
    const store = new RedisRateLimitStore(createRedisDriver(), { defaultMax: 5, defaultWindowMs: 60_000 });
    const first = await incr(store, 'user-1');
    const second = await incr(store, 'user-1');

    expect(first.current).toBe(1);
    expect(second.current).toBe(2);
    // Window default is 60s → ttl is reported in ms.
    expect(first.ttl).toBeGreaterThan(0);
    expect(first.ttl).toBeLessThanOrEqual(60_000);
  });

  it('keeps counting past the limit so the plugin can detect an overage', async () => {
    const store = new RedisRateLimitStore(createRedisDriver(), { defaultMax: 2, defaultWindowMs: 60_000 });
    await incr(store, 'user-2');
    await incr(store, 'user-2');
    const third = await incr(store, 'user-2');
    expect(third.current).toBe(3);
  });

  it('isolates counters per key', async () => {
    const store = new RedisRateLimitStore(createRedisDriver(), { defaultWindowMs: 60_000 });
    await incr(store, 'a');
    await incr(store, 'a');
    const b = await incr(store, 'b');
    expect(b.current).toBe(1);
  });

  it('child() reuses the same store so route overrides share the driver', () => {
    const store = new RedisRateLimitStore(createRedisDriver());
    expect(store.child!({} as never)).toBeInstanceOf(RedisRateLimitStore);
  });

  it('factory class is instantiable the way @fastify/rate-limit does it', async () => {
    const Store = createRedisRateLimitStoreClass(createRedisDriver(), { defaultMax: 10, defaultWindowMs: 60_000 });
    const store = new Store({ max: 10, timeWindow: 60_000 });
    const res = await incr(store as unknown as RedisRateLimitStore, 'factory-key');
    expect(res.current).toBe(1);
    expect(res.ttl).toBeGreaterThan(0);
  });

  it('honours a per-call timeWindow smaller than the default', async () => {
    const store = new RedisRateLimitStore(createRedisDriver(), { defaultWindowMs: 3_600_000 });
    const res = await incr(store, 'windowed', 5_000);
    expect(res.ttl).toBeLessThanOrEqual(5_000);
  });
});
