/**
 * Redis Driver — Real Redis integration for caching, pub/sub, and token blacklist
 *
 * Replaces in-memory Map caches with Redis-backed storage:
 * - Token blacklist (Set with TTL)
 * - Rate limiter state
 * - Pub/sub for cross-node event propagation
 * - Distributed locks
 * - Cache with TTL
 */

// Redis driver — wraps ioredis when available, falls back to in-memory Map
// In production, install: pnpm add ioredis

// Try to require ioredis (ESM-safe via createRequire)
import { createRequire } from 'node:module';
const _require = createRequire(import.meta.url);


// =============================================================================
// Types
// =============================================================================

export interface RedisConfig {
  url: string;
  keyPrefix: string;
  maxRetries: number;
  retryDelayMs: number;
  enableAutoPipelining: boolean;
  /**
   * Optional Redis Sentinel endpoints as `host:port` strings. When set (or when
   * `REDIS_SENTINELS` is present), the driver connects through Sentinel so a
   * primary failover is picked up automatically. `url` is still used as the
   * fallback / for the in-memory shim decision.
   */
  sentinels: string[];
  /** Sentinel master group name. Defaults to `REDIS_SENTINEL_MASTER` or `optimus-master`. */
  sentinelMasterName: string;
  /** Password for the Redis data nodes (Sentinel `auth-pass`). */
  password?: string;
  /** Password for the Sentinel nodes themselves. */
  sentinelPassword?: string;
}

export interface RedisHealth {
  connected: boolean;
  latencyMs: number;
  memoryUsage: string;
  uptimeSeconds: number;
}

// =============================================================================
// Redis Driver
// =============================================================================

export class RedisDriver {
  private publisher: any = null;
  private subscriber: any = null;
  private memShim: any = null;
  private config: RedisConfig;
  private isConnected_ = false;
  /** True when the live clients are connected through Redis Sentinel. */
  private sentinelMode = false;

  constructor(config: Partial<RedisConfig> = {}) {
    this.config = {
      url: process.env.REDIS_URL || 'redis://localhost:6379',
      keyPrefix: process.env.REDIS_KEY_PREFIX || 'optimus:',
      maxRetries: parseInt(process.env.REDIS_MAX_RETRIES || '3', 10),
      retryDelayMs: parseInt(process.env.REDIS_RETRY_DELAY || '1000', 10),
      enableAutoPipelining: true,
      sentinels: parseSentinelList(process.env.REDIS_SENTINELS),
      sentinelMasterName: process.env.REDIS_SENTINEL_MASTER || 'optimus-master',
      password: process.env.REDIS_PASSWORD || undefined,
      sentinelPassword: process.env.REDIS_SENTINEL_PASSWORD || undefined,
      ...config,
    };
  }

  /** Connect to Redis */
  async connect(): Promise<boolean> {
    // Check if ioredis is available — wrap in try/catch since ioredis is optional
    let RedisModule: any;
    try {
      RedisModule = _require('ioredis');
    } catch {
      RedisModule = null;
    }
    if (!RedisModule) {
      console.warn('[RedisDriver] ioredis not installed — using in-memory fallback. Install with: pnpm add ioredis');
      this.isConnected_ = true;
      return true;
    }

    try {
      const commonOpts = {
        maxRetriesPerRequest: this.config.maxRetries,
        retryStrategy: (times: number) => {
          if (times > this.config.maxRetries) return null;
          return Math.min(times * this.config.retryDelayMs, 5000);
        },
        enableAutoPipelining: this.config.enableAutoPipelining,
        keyPrefix: this.config.keyPrefix,
        lazyConnect: false,
        // Fail fast when no server is listening so startup uses the memory shim
        // instead of blocking on the default retry loop.
        connectTimeout: parseInt(process.env.REDIS_CONNECT_TIMEOUT || '2000', 10),
      };

      // Attach an error handler before connecting so a missing/unreachable
      // server surfaces as a handled event rather than an unhandled throw.
      const onError = (err: Error) => console.warn('[RedisDriver] Connection error:', err.message);

      // Sentinel mode: connect through the sentinel set so a primary failover is
      // resolved transparently. Otherwise fall back to the single `REDIS_URL`.
      const useSentinel = this.config.sentinels.length > 0;
      const clientOptions: any = useSentinel
        ? {
            ...commonOpts,
            sentinels: this.config.sentinels.map((hp) => {
              const [host, port] = hp.split(':');
              return { host, port: parseInt(port || '26379', 10) };
            }),
            name: this.config.sentinelMasterName,
            password: this.config.password,
            sentinelPassword: this.config.sentinelPassword,
          }
        : this.config.url;

      // SUBSCRIBE puts a connection into subscriber mode, after which Redis
      // rejects ordinary commands. ioredis's ready check sends INFO on every
      // (re)connect, so it races our first SUBSCRIBE and fails with "Connection
      // in subscriber mode" — the error surfaces as an unhandled client error.
      // The subscriber therefore skips the ready check, and its commands queue
      // instead of failing fast (a failover must not abort an in-flight
      // subscribe). The publisher keeps the default behaviour.
      const subscriberOpts = {
        ...commonOpts,
        enableReadyCheck: false,
        maxRetriesPerRequest: null as unknown as number,
      };

      this.publisher = new RedisModule(clientOptions, useSentinel ? undefined : commonOpts);
      this.subscriber = useSentinel
        ? new RedisModule({ ...(clientOptions as Record<string, unknown>), ...subscriberOpts })
        : new RedisModule(clientOptions, subscriberOpts);
      this.publisher.on('error', onError);
      this.subscriber.on('error', onError);

      // Test connection, but never block startup on an unreachable server:
      // give up after the connect timeout and use the in-memory shim instead.
      const connectTimeoutMs = parseInt(process.env.REDIS_CONNECT_TIMEOUT || '2000', 10);
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          this.publisher.ping(),
          new Promise((_resolve, reject) => {
            timer = setTimeout(() => reject(new Error('connect timeout')), connectTimeoutMs + 500);
          }),
        ]);
      } finally {
        if (timer) clearTimeout(timer);
      }

      this.isConnected_ = true;
      this.sentinelMode = useSentinel;
      console.log(`[RedisDriver] Connected${useSentinel ? ` via Sentinel (master=${this.config.sentinelMasterName}, sentinels=${this.config.sentinels.join(',')})` : ''}`);
      return true;
    } catch (err: any) {
      console.error('[RedisDriver] Connection failed:', err.message);
      console.warn('[RedisDriver] Falling back to in-memory operations');
      // Drop the broken clients so pub/sub route through the in-memory shim —
      // leaving them set would make every later operation throw.
      try { this.publisher?.disconnect?.(); } catch { /* ignore */ }
      try { this.subscriber?.disconnect?.(); } catch { /* ignore */ }
      this.publisher = null;
      this.subscriber = null;
      this.isConnected_ = true; // Allow in-memory fallback
      return true;
    }
  }

  /** Check if connected */
  get isConnected(): boolean {
    return this.isConnected_;
  }

  /** Which backend is actually serving reads/writes. */
  get backend(): 'redis' | 'memory' {
    return this.publisher ? 'redis' : 'memory';
  }

  /** True when reads/writes are routed through Redis Sentinel (HA mode). */
  get isSentinel(): boolean {
    return this.sentinelMode;
  }

  /** In-memory Map for fallback when ioredis is not installed */
  private memStore: Map<string, string> = new Map();
  /** Expiry (epoch ms) per key for the in-memory fallback TTL accounting */
  private memExpiry: Map<string, number> = new Map();
  private memSubHandlers: Record<string, Array<(msg: string) => void>> = {};
  private memMsgHandlers: Array<(ch: string, msg: string) => void> = [];

  /** Channel → handlers. One dispatcher is attached, not one listener per subscribe. */
  private channelHandlers: Map<string, Set<(message: unknown) => void>> = new Map();
  private dispatcherAttached = false;

  /** Get the publisher instance (lazy-initializes the shared mem shim if needed) */
  get pub(): any {
    if (this.publisher) return this.publisher;
    if (!this.memShim) this.memShim = this.buildMemShim();
    return this.memShim;
  }

  /** Get the subscriber instance (uses the same shared mem shim) */
  get sub(): any {
    if (this.subscriber) return this.subscriber;
    if (!this.memShim) this.memShim = this.buildMemShim();
    return this.memShim;
  }

  /** Build the shared in-memory fallback shim */
  private buildMemShim(): any {
    const store = this.memStore;
    const expiry = this.memExpiry;
    const subHandlers = this.memSubHandlers;
    const msgHandlers = this.memMsgHandlers;
    const isLive = (key: string): boolean => {
      const exp = expiry.get(key);
      if (exp !== undefined && exp <= Date.now()) {
        store.delete(key);
        expiry.delete(key);
        return false;
      }
      return store.has(key);
    };
    const setExpiry = (key: string, seconds: number) => {
      expiry.set(key, Date.now() + seconds * 1000);
      setTimeout(() => { store.delete(key); expiry.delete(key); }, seconds * 1000).unref?.();
    };
    return {
      set: async (key: string, value: any, ...args: any[]) => {
        const opts = args.map((a) => String(a).toUpperCase());
        const nx = opts.includes('NX');
        // Support NX (set if not exists) for distributed locks
        if (nx && isLive(key)) {
          return null; // Key already exists, don't overwrite
        }
        store.set(key, typeof value === 'string' ? value : JSON.stringify(value));
        const exIdx = opts.indexOf('EX');
        if (exIdx !== -1) {
          const seconds = parseInt(String(args[exIdx + 1]), 10);
          if (Number.isFinite(seconds)) setExpiry(key, seconds);
        }
        return 'OK';
      },
      get: async (key: string) => (isLive(key) ? store.get(key) || null : null),
      del: async (...keys: string[]) => { let c = 0; for (const k of keys) { if (store.delete(k)) c++; expiry.delete(k); } return c; },
      exists: async (key: string) => (isLive(key) ? 1 : 0),
      incr: async (key: string) => {
        const v = parseInt(isLive(key) ? store.get(key) || '0' : '0', 10) + 1;
        store.set(key, v.toString());
        return v;
      },
      expire: async (key: string, seconds: number) => {
        if (!store.has(key)) return 0;
        setExpiry(key, seconds);
        return 1;
      },
      ttl: async (key: string) => {
        if (!isLive(key)) return -2;
        const exp = expiry.get(key);
        if (exp === undefined) return -1;
        return Math.max(0, Math.ceil((exp - Date.now()) / 1000));
      },
      ping: async () => 'PONG',
      info: async (_section: string) => 'used_memory_human:0B\\nuptime_in_seconds:0',
      publish: async (channel: string, message: string) => {
        (subHandlers[channel] || []).forEach(h => h(message));
        msgHandlers.forEach(h => h(channel, message));
        return 1;
      },
      subscribe: async (channel: string, cb?: (err: Error | null) => void) => {
        if (!subHandlers[channel]) subHandlers[channel] = [];
        if (cb) cb(null);
      },
      on: (event: string, handler: (...args: any[]) => void) => {
        if (event === 'message') {
          msgHandlers.push((ch: string, msg: string) => handler(ch, msg));
        }
      },
      disconnect: () => {},
      quit: async () => 'OK',
    };
  }

  // =========================================================================
  // Token Blacklist (JWT revocation)
  // =========================================================================

  /** Add a token to the blacklist with TTL matching the token's expiry */
  async blacklistToken(jti: string, ttlSeconds: number = 86400): Promise<void> {
    await this.pub.set(`blacklist:${jti}`, '1', 'EX', ttlSeconds);
  }

  /** Check if a token is blacklisted */
  async isTokenBlacklisted(jti: string): Promise<boolean> {
    const result = await this.pub.exists(`blacklist:${jti}`);
    return result === 1;
  }

  // =========================================================================
  // Rate Limiting
  // =========================================================================

  /** Check and increment rate limit counter */
  async checkRateLimit(key: string, maxRequests: number, windowSeconds: number): Promise<{ allowed: boolean; remaining: number; ttl: number; count: number }> {
    const now = Date.now();
    const windowKey = `ratelimit:${key}:${Math.floor(now / (windowSeconds * 1000))}`;

    const count = await this.pub.incr(windowKey);
    if (count === 1) {
      await this.pub.expire(windowKey, windowSeconds);
    }

    const ttl = await this.pub.ttl(windowKey);
    return {
      allowed: count <= maxRequests,
      remaining: Math.max(0, maxRequests - count),
      ttl: Math.max(0, ttl),
      count,
    };
  }

  // =========================================================================
  // Distributed Cache
  // =========================================================================

  /** Cache a value with TTL */
  async cacheSet(key: string, value: unknown, ttlSeconds: number = 300): Promise<void> {
    const serialized = JSON.stringify(value);
    await this.pub.set(`cache:${key}`, serialized, 'EX', ttlSeconds);
  }

  /** Get a cached value */
  async cacheGet<T>(key: string): Promise<T | null> {
    const raw = await this.pub.get(`cache:${key}`);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }

  /** Delete a cached key */
  async cacheDel(key: string): Promise<void> {
    await this.pub.del(`cache:${key}`);
  }

  // =========================================================================
  // Distributed Locks
  // =========================================================================

  /** Acquire a distributed lock with auto-release */
  async acquireLock(lockKey: string, ttlSeconds: number = 30): Promise<boolean> {
    const result = await this.pub.set(`lock:${lockKey}`, process.pid.toString(), 'NX', 'EX', ttlSeconds);
    return result === 'OK';
  }

  /** Release a distributed lock */
  async releaseLock(lockKey: string): Promise<void> {
    await this.pub.del(`lock:${lockKey}`);
  }

  // =========================================================================
  // Pub/Sub
  // =========================================================================

  /** Publish an event to a channel */
  async publish(channel: string, message: unknown): Promise<void> {
    const serialized = JSON.stringify(message);
    await this.pub.publish(channel, serialized);
  }

  /** Subscribe to a channel */
  async subscribe(channel: string, handler: (message: unknown) => void): Promise<void> {
    let handlers = this.channelHandlers.get(channel);
    if (!handlers) {
      handlers = new Set();
      this.channelHandlers.set(channel, handlers);
    }
    handlers.add(handler);

    this.attachMessageDispatcher();

    await this.sub.subscribe(channel, (err: Error | null) => {
      if (err) console.error(`[RedisDriver] Subscribe error on ${channel}:`, err.message);
    });
  }

  /** Remove a previously registered handler for a channel. */
  unsubscribe(channel: string, handler?: (message: unknown) => void): void {
    if (!handler) {
      this.channelHandlers.delete(channel);
      return;
    }
    const handlers = this.channelHandlers.get(channel);
    if (!handlers) return;
    handlers.delete(handler);
    if (handlers.size === 0) this.channelHandlers.delete(channel);
  }

  /**
   * Attach the single 'message' dispatcher. Registering a listener per
   * `subscribe()` call leaks listeners (and warns past the client's limit); the
   * channel map also makes the routing explicit.
   */
  private attachMessageDispatcher(): void {
    if (this.dispatcherAttached) return;
    const target = this.sub; // real subscriber when connected, memory shim otherwise
    target.on('message', (ch: string, raw: string) => this.dispatchMessage(ch, raw));
    this.dispatcherAttached = true;
  }

  private dispatchMessage(channel: string, raw: string): void {
    const handlers = this.channelHandlers.get(channel);
    if (!handlers || handlers.size === 0) return;

    let message: unknown = raw;
    try {
      message = JSON.parse(raw);
    } catch {
      // Not JSON — deliver the raw string rather than dropping it.
    }

    for (const handler of handlers) {
      try {
        handler(message);
      } catch (err) {
        console.error(`[RedisDriver] Subscriber error on ${channel}:`, err instanceof Error ? err.message : err);
      }
    }
  }

  // =========================================================================
  // Health
  // =========================================================================

  /** Perform a health check */
  async healthCheck(): Promise<RedisHealth> {
    const start = Date.now();
    try {
      const info = await this.pub.info('memory');
      const memoryMatch = info.match(/used_memory_human:([^\r\n]+)/);
      const uptimeMatch = info.match(/uptime_in_seconds:(\d+)/);

      return {
        connected: true,
        latencyMs: Date.now() - start,
        memoryUsage: memoryMatch?.[1]?.trim() || 'unknown',
        uptimeSeconds: uptimeMatch ? parseInt(uptimeMatch[1], 10) : 0,
      };
    } catch (err: any) {
      return { connected: false, latencyMs: Date.now() - start, memoryUsage: '0', uptimeSeconds: 0 };
    }
  }

  // =========================================================================
  // Connection Management
  // =========================================================================

  /** Disconnect from Redis */
  async disconnect(): Promise<void> {
    if (this.publisher && typeof this.publisher.disconnect === 'function') {
      this.publisher.disconnect();
    }
    this.publisher = null;
    if (this.subscriber && typeof this.subscriber.disconnect === 'function') {
      this.subscriber.disconnect();
    }
    this.subscriber = null;
    this.isConnected_ = false;
    console.log('[RedisDriver] Disconnected');
  }
}

// =============================================================================
// Helpers
// =============================================================================

/**
 * Parse a comma-separated `host:port,host:port` list (e.g. `REDIS_SENTINELS`).
 * Returns `[]` for an unset/blank value so single-URL deployments are untouched.
 */
function parseSentinelList(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

// =============================================================================
// Factory
// =============================================================================

export function createRedisDriver(config?: Partial<RedisConfig>): RedisDriver {
  return new RedisDriver(config);
}
