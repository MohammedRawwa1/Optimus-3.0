/**
 * RateLimitStore — a `@fastify/rate-limit` compatible store backed by
 * `RedisDriver`.
 *
 * `@fastify/rate-limit` ships an in-process `LocalStore` by default, which means
 * a multi-node deployment enforces the limit *per node* instead of globally. This
 * adapter routes the counter through the Redis driver, so the configured window
 * is respected across every instance, while still degrading to the in-memory
 * shim when Redis (or `ioredis`) is unavailable.
 *
 * The driver's `checkRateLimit` uses fixed windows and returns a TTL in seconds;
 * the Fastify plugin expects milliseconds, so we convert on the way out.
 */

import { RedisDriver, createRedisDriver } from './drivers/redis-driver.js';

export interface RateLimitStoreResult {
  current: number;
  ttl: number;
}

export type RateLimitStoreCallback = (error: Error | null, result?: RateLimitStoreResult) => void;

export interface FastifyRateLimitStore {
  incr(key: string, callback: RateLimitStoreCallback, timeWindow?: number, max?: number): void;
  child?(routeOptions: unknown): FastifyRateLimitStore;
}

export interface RedisRateLimitStoreOptions {
  /** Default window in milliseconds when the plugin omits one. Default 60000. */
  defaultWindowMs?: number;
  /** Default max requests when the plugin omits one. Default 100. */
  defaultMax?: number;
  /** Namespace prefix for the counter keys. Default 'api'. */
  namespace?: string;
}

export class RedisRateLimitStore implements FastifyRateLimitStore {
  private driver: RedisDriver;
  private defaultWindowMs: number;
  private defaultMax: number;
  private namespace: string;

  constructor(driver?: RedisDriver, options: RedisRateLimitStoreOptions = {}) {
    this.driver = driver ?? createRedisDriver();
    this.defaultWindowMs = options.defaultWindowMs ?? 60_000;
    this.defaultMax = options.defaultMax ?? 100;
    this.namespace = options.namespace ?? 'api';
  }

  /**
   * The plugin calls `child()` when a route or plugin scope overrides the
   * rate-limit options. The driver is shared, so we can simply return ourselves.
   */
  child(_routeOptions?: unknown): RedisRateLimitStore {
    return this;
  }

  incr(key: string, callback: RateLimitStoreCallback, timeWindow?: number, max?: number): void {
    const windowMs = typeof timeWindow === 'number' && Number.isFinite(timeWindow) && timeWindow > 0
      ? timeWindow
      : this.defaultWindowMs;
    const windowSeconds = Math.max(1, Math.ceil(windowMs / 1000));
    const limit = typeof max === 'number' && Number.isFinite(max) ? max : this.defaultMax;

    this.driver
      .checkRateLimit(`${this.namespace}:${key}`, limit, windowSeconds)
      .then((result) => {
        callback(null, { current: result.count, ttl: Math.max(0, result.ttl) * 1000 });
      })
      .catch((err: unknown) => {
        callback(err instanceof Error ? err : new Error(String(err)));
      });
  }
}

/** Factory mirroring the other orchestrator factories. */
export function createRedisRateLimitStore(
  driver?: RedisDriver,
  options?: RedisRateLimitStoreOptions,
): RedisRateLimitStore {
  return new RedisRateLimitStore(driver, options);
}

/**
 * `@fastify/rate-limit` expects the `store` option to be a *constructor* it can
 * call as `new Store(pluginOptions)`. This factory closes over the shared driver
 * and returns a class the plugin can instantiate directly:
 *
 * ```ts
 * await app.register(rateLimit, {
 *   store: createRedisRateLimitStoreClass(ctx.redis, { defaultMax: 100 }),
 * });
 * ```
 *
 * The plugin-supplied options are ignored — we already know the driver, window,
 * and limit to use, and route-level overrides arrive through `child()`.
 */
export function createRedisRateLimitStoreClass(
  driver?: RedisDriver,
  options?: RedisRateLimitStoreOptions,
): new (pluginOptions?: unknown) => RedisRateLimitStore {
  return class BoundRedisRateLimitStore extends RedisRateLimitStore {
    constructor(_pluginOptions?: unknown) {
      super(driver, options);
    }
  };
}
