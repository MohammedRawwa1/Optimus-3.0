/**
 * Resilience Engine — Circuit breakers, bulkheads, retry with backoff,
 * health registries, error budgets, SLOs, and recovery checkpoints
 *
 * Fills gaps from the Backend Resilience Checklist:
 * - HTTP status handling (all 1xx-5xx codes)
 * - Circuit breakers
 * - Bulkheads
 * - Retry with exponential backoff
 * - Error budgets & SLOs/SLIs
 * - Recovery checkpoints
 * - Graceful degradation
 * - Idempotency
 * - Transaction compensation
 */

import { EventBus, globalEventBus, Result, success, failure } from '@optimus/core';

// =============================================================================
// Types
// =============================================================================

export type CircuitState = 'closed' | 'open' | 'half-open';
export type BulkheadStrategy = 'semaphore' | 'thread-pool' | 'queue';
export type BackoffStrategy = 'exponential' | 'linear' | 'fixed' | 'decorrelated-jitter';

// =============================================================================
// Circuit Breaker
// =============================================================================

export interface CircuitBreakerConfig {
  /** Failure count to open the circuit (default: 5) */
  failureThreshold: number;
  /** Success count to close the circuit in half-open state (default: 3) */
  successThreshold: number;
  /** Milliseconds before transitioning from open to half-open (default: 30000) */
  resetTimeoutMs: number;
  /** Maximum requests allowed in half-open state (default: 1) */
  halfOpenMaxRequests: number;
  /** Record successful calls (default: true) */
  recordSuccesses: boolean;
  /** Record timeout as failure (default: true) */
  countTimeoutAsFailure: boolean;
}

export interface CircuitBreakerStats {
  state: CircuitState;
  failureCount: number;
  successCount: number;
  halfOpenSuccessCount: number;
  totalCalls: number;
  totalFailures: number;
  lastFailureTime: number | null;
  openSince: number | null;
}

export class CircuitBreaker {
  private config: CircuitBreakerConfig;
  private state: CircuitState = 'closed';
  private failureCount = 0;
  private successCount = 0;
  private halfOpenSuccessCount = 0;
  private totalCalls = 0;
  private totalFailures = 0;
  private lastFailureTime: number | null = null;
  private openSince: number | null = null;

  constructor(name: string, config?: Partial<CircuitBreakerConfig>) {
    this.config = {
      failureThreshold: 5,
      successThreshold: 3,
      resetTimeoutMs: 30000,
      halfOpenMaxRequests: 1,
      recordSuccesses: true,
      countTimeoutAsFailure: true,
      ...config,
    };
  }

  /** Check if the circuit allows a call through */
  async call<T>(fn: () => Promise<T>, timeoutMs?: number): Promise<T> {
    this.totalCalls++;

    if (this.state === 'open') {
      if (this.shouldAttemptReset()) {
        this.state = 'half-open';
      } else {
        throw new CircuitBreakerOpenError();
      }
    }

    try {
      let result: T;
      if (timeoutMs && timeoutMs > 0) {
        result = await this.withTimeout(fn, timeoutMs);
      } else {
        result = await fn();
      }

      this.onSuccess();
      return result;
    } catch (err: unknown) {
      const isTimeout = err instanceof DOMException && err.name === 'AbortError';
      if (isTimeout && !this.config.countTimeoutAsFailure) {
        this.onSuccess();
        throw err;
      }
      this.onFailure();
      throw err;
    }
  }

  /** Execute with timeout */
  private async withTimeout<T>(fn: () => Promise<T>, timeoutMs: number): Promise<T> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const result = await fn();
      return result;
    } finally {
      clearTimeout(timeout);
    }
  }

  private onSuccess(): void {
    this.successCount++;
    if (this.state === 'half-open') {
      this.halfOpenSuccessCount++;
      if (this.halfOpenSuccessCount >= this.config.successThreshold) {
        this.reset();
      }
    }
  }

  private onFailure(): void {
    this.failureCount++;
    this.totalFailures++;
    this.lastFailureTime = Date.now();

    if (this.state === 'half-open') {
      this.state = 'open';
      this.openSince = Date.now();
    } else if (this.failureCount >= this.config.failureThreshold) {
      this.trip();
    }
  }

  private trip(): void {
    this.state = 'open';
    this.openSince = Date.now();
    this.halfOpenSuccessCount = 0;
  }

  private reset(): void {
    this.state = 'closed';
    this.failureCount = 0;
    this.successCount = 0;
    this.halfOpenSuccessCount = 0;
    this.openSince = null;
  }

  private shouldAttemptReset(): boolean {
    if (!this.openSince) return false;
    return Date.now() - this.openSince >= this.config.resetTimeoutMs;
  }

  getState(): CircuitState { return this.state; }
  getStats(): CircuitBreakerStats {
    return {
      state: this.state,
      failureCount: this.failureCount,
      successCount: this.successCount,
      halfOpenSuccessCount: this.halfOpenSuccessCount,
      totalCalls: this.totalCalls,
      totalFailures: this.totalFailures,
      lastFailureTime: this.lastFailureTime,
      openSince: this.openSince,
    };
  }
}

export class CircuitBreakerOpenError extends Error {
  constructor() {
    super('Circuit breaker is open');
    this.name = 'CircuitBreakerOpenError';
  }
}

// =============================================================================
// Bulkhead — Isolates resources per agent/pool
// =============================================================================

export interface BulkheadConfig {
  maxConcurrentCalls: number;
  maxQueueSize: number;
  strategy: BulkheadStrategy;
  queueTimeoutMs: number;
}

export class Bulkhead {
  private config: BulkheadConfig;
  private activeCalls = 0;
  private queue: Array<{ resolve: (v: void) => void; reject: (e: Error) => void }> = [];
  private totalRejected = 0;
  private totalQueued = 0;

  constructor(name: string, config?: Partial<BulkheadConfig>) {
    this.config = {
      maxConcurrentCalls: 10,
      maxQueueSize: 100,
      strategy: 'semaphore',
      queueTimeoutMs: 30000,
      ...config,
    };
  }

  /** Execute a function within the bulkhead's capacity */
  async execute<T>(fn: () => Promise<T>): Promise<T> {
    if (this.activeCalls < this.config.maxConcurrentCalls) {
      this.activeCalls++;
      try {
        return await fn();
      } finally {
        this.activeCalls--;
        this.processNextFromQueue();
      }
    }

    if (this.queue.length >= this.config.maxQueueSize) {
      this.totalRejected++;
      throw new BulkheadRejectedError('Max queue size reached');
    }

    // Queue the call
    return new Promise<T>((resolve, reject) => {
      const timeout = setTimeout(() => {
        const idx = this.queue.findIndex((item) => item.reject === reject);
        if (idx >= 0) this.queue.splice(idx, 1);
        reject(new BulkheadRejectedError('Queue timeout'));
      }, this.config.queueTimeoutMs);

      this.queue.push({
        resolve: () => {
          clearTimeout(timeout);
          this.activeCalls++;
          fn().then(resolve).catch(reject).finally(() => {
            this.activeCalls--;
            this.processNextFromQueue();
          });
        },
        reject: (e) => {
          clearTimeout(timeout);
          reject(e);
        },
      });
      this.totalQueued++;
    });
  }

  private processNextFromQueue(): void {
    if (this.queue.length > 0 && this.activeCalls < this.config.maxConcurrentCalls) {
      const next = this.queue.shift()!;
      next.resolve();
    }
  }

  getStats(): { activeCalls: number; queueDepth: number; totalRejected: number; totalQueued: number } {
    return {
      activeCalls: this.activeCalls,
      queueDepth: this.queue.length,
      totalRejected: this.totalRejected,
      totalQueued: this.totalQueued,
    };
  }
}

export class BulkheadRejectedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BulkheadRejectedError';
  }
}

// =============================================================================
// Retry with Exponential Backoff
// =============================================================================

export interface RetryConfig {
  maxRetries: number;
  baseDelayMs: number;
  maxDelayMs: number;
  strategy: BackoffStrategy;
  /** Retryable error names (empty = retry all) */
  retryableErrors: string[];
  /** Retryable HTTP status codes */
  retryableStatusCodes: number[];
  jitterFactor: number; // 0-1, adds randomness
}

const DEFAULT_RETRY_CONFIG: RetryConfig = {
  maxRetries: 3,
  baseDelayMs: 1000,
  maxDelayMs: 30000,
  strategy: 'exponential',
  retryableErrors: ['RateLimitError', 'ProviderError', 'NetworkError', 'TimeoutError'],
  retryableStatusCodes: [408, 429, 500, 502, 503, 504],
  jitterFactor: 0.1,
};

/** Compute delay with the given strategy */
export function computeBackoffDelay(
  attempt: number,
  config: RetryConfig = DEFAULT_RETRY_CONFIG
): number {
  let delay: number;

  switch (config.strategy) {
    case 'exponential':
      delay = config.baseDelayMs * Math.pow(2, attempt);
      break;
    case 'linear':
      delay = config.baseDelayMs * (attempt + 1);
      break;
    case 'fixed':
      delay = config.baseDelayMs;
      break;
    case 'decorrelated-jitter':
      delay = config.baseDelayMs + Math.random() * (config.baseDelayMs * 2);
      break;
    default:
      delay = config.baseDelayMs * Math.pow(2, attempt);
  }

  // Cap at max delay
  delay = Math.min(delay, config.maxDelayMs);

  // Add jitter
  if (config.jitterFactor > 0) {
    const jitter = delay * config.jitterFactor * (Math.random() - 0.5);
    delay = Math.max(0, delay + jitter);
  }

  return Math.round(delay);
}

/** Retry a function with exponential backoff */
export async function retryWithBackoff<T>(
  fn: () => Promise<T>,
  config: Partial<RetryConfig> = {},
  isRetryable?: (error: Error) => boolean
): Promise<T> {
  const cfg = { ...DEFAULT_RETRY_CONFIG, ...config };
  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= cfg.maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err: unknown) {
      lastError = err instanceof Error ? err : new Error(String(err));

      if (attempt >= cfg.maxRetries) break;

      // Check if error is retryable
      if (isRetryable) {
        if (!isRetryable(lastError)) throw lastError;
      } else {
        const isRetryableName = cfg.retryableErrors.some(
          (e) => lastError!.name.includes(e) || lastError!.message.includes(e)
        );
        if (!isRetryableName) throw lastError;
      }

      const delay = computeBackoffDelay(attempt, cfg);
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }

  throw lastError || new Error('Retry failed');
}

/** Retry with HTTP status-aware retryability */
export function createHttpRetryableFn(statusCode: number): boolean {
  return DEFAULT_RETRY_CONFIG.retryableStatusCodes.includes(statusCode);
}

/** Check if an HTTP status is retryable */
export function isHttpStatusRetryable(status: number): boolean {
  // 408: Request Timeout, 429: Too Many Requests
  // 5xx: Server errors (retryable)
  if (status === 408 || status === 429) return true;
  if (status >= 500 && status < 600) return true;
  return false;
}

/** Convert HTTP status to a meaningful error message */
export function httpStatusToMessage(status: number): string {
  const statusMessages: Record<number, string> = {
    400: 'Bad Request — malformed syntax',
    401: 'Unauthorized — missing or invalid credentials',
    402: 'Payment Required — quota exceeded',
    403: 'Forbidden — insufficient permissions',
    404: 'Not Found — resource does not exist',
    405: 'Method Not Allowed — HTTP method not supported',
    406: 'Not Acceptable — cannot produce response format',
    407: 'Proxy Authentication Required',
    408: 'Request Timeout — server waited too long',
    409: 'Conflict — resource state conflict',
    410: 'Gone — resource permanently removed',
    411: 'Length Required — Content-Length header required',
    412: 'Precondition Failed — condition evaluated false',
    413: 'Payload Too Large — request exceeds size limit',
    414: 'URI Too Long — request URL too long',
    415: 'Unsupported Media Type — content type not supported',
    416: 'Range Not Satisfiable — invalid range header',
    417: 'Expectation Failed — expectation could not be met',
    418: 'I\'m a Teapot — RFC 2324',
    421: 'Misdirected Request — request not for this server',
    422: 'Unprocessable Entity — semantic errors in request',
    423: 'Locked — resource is locked',
    424: 'Failed Dependency — prerequisite failed',
    425: 'Too Early — replay risk',
    426: 'Upgrade Required — switch to a different protocol',
    428: 'Precondition Required — origin server requires conditional request',
    429: 'Too Many Requests — rate limit exceeded',
    431: 'Request Header Fields Too Large',
    451: 'Unavailable For Legal Reasons',
    500: 'Internal Server Error — generic server error',
    501: 'Not Implemented — server does not support function',
    502: 'Bad Gateway — upstream server error',
    503: 'Service Unavailable — temporarily overloaded or down',
    504: 'Gateway Timeout — upstream server timed out',
    505: 'HTTP Version Not Supported',
    506: 'Variant Also Negotiates — server configuration error',
    507: 'Insufficient Storage — server cannot store representation',
    508: 'Loop Detected — infinite loop in processing',
    509: 'Bandwidth Limit Exceeded',
    510: 'Not Extended — policy requirements not met',
    511: 'Network Authentication Required',
  };

  if (statusMessages[status]) return `HTTP ${status}: ${statusMessages[status]}`;
  if (status >= 100 && status < 200) return `HTTP ${status}: Informational`;
  if (status >= 200 && status < 300) return `HTTP ${status}: Success`;
  if (status >= 300 && status < 400) return `HTTP ${status}: Redirection`;
  if (status >= 400 && status < 500) return `HTTP ${status}: Client Error`;
  if (status >= 500 && status < 600) return `HTTP ${status}: Server Error`;
  return `HTTP ${status}: Unknown Status Code`;
}

// =============================================================================
// Error Budget & SLO/SLI Tracker
// =============================================================================

export interface SLOConfig {
  /** Target availability as ratio (e.g. 0.99 = 99%) */
  targetAvailability: number;
  /** Budget period in ms (default: 30 days) */
  budgetPeriodMs: number;
  /** Window for SLI measurements in ms (default: 5 min) */
  sliWindowMs: number;
}

export interface SLIMeasurement {
  timestamp: number;
  totalRequests: number;
  successfulRequests: number;
  errorRequests: number;
  latencyP50: number;
  latencyP95: number;
  latencyP99: number;
}

export class ErrorBudgetTracker {
  private config: SLOConfig;
  private measurements: SLIMeasurement[] = [];
  private windowStart: number;
  private windowRequests = 0;
  private windowErrors = 0;
  private latencies: number[] = [];

  constructor(config?: Partial<SLOConfig>) {
    this.config = {
      targetAvailability: 0.99,
      budgetPeriodMs: 30 * 24 * 60 * 60 * 1000, // 30 days
      sliWindowMs: 5 * 60 * 1000, // 5 minutes
      ...config,
    };
    this.windowStart = Date.now();
  }

  /** Record a request outcome */
  recordRequest(success: boolean, latencyMs: number): void {
    this.windowRequests++;
    this.latencies.push(latencyMs);

    if (!success) {
      this.windowErrors++;
    }
  }

  /** Flush the current window to a measurement */
  flushWindow(): SLIMeasurement {
    const sorted = [...this.latencies].sort((a, b) => a - b);
    const measurement: SLIMeasurement = {
      timestamp: Date.now(),
      totalRequests: this.windowRequests,
      successfulRequests: this.windowRequests - this.windowErrors,
      errorRequests: this.windowErrors,
      latencyP50: sorted.length > 0 ? sorted[Math.floor(sorted.length * 0.5)] : 0,
      latencyP95: sorted.length > 0 ? sorted[Math.floor(sorted.length * 0.95)] : 0,
      latencyP99: sorted.length > 0 ? sorted[Math.floor(sorted.length * 0.99)] : 0,
    };

    this.measurements.push(measurement);
    if (this.measurements.length > 100) this.measurements.shift();

    // Reset window
    this.windowStart = Date.now();
    this.windowRequests = 0;
    this.windowErrors = 0;
    this.latencies = [];

    return measurement;
  }

  /** Get remaining error budget for current period */
  getRemainingBudget(): { totalBudget: number; consumed: number; remaining: number; percentageRemaining: number } {
    const periodStart = Date.now() - this.config.budgetPeriodMs;
    const periodMeasurements = this.measurements.filter((m) => m.timestamp >= periodStart);

    const totalRequests = periodMeasurements.reduce((s, m) => s + m.totalRequests, 0);
    const totalErrors = periodMeasurements.reduce((s, m) => s + m.errorRequests, 0);

    const allowedErrors = Math.floor(totalRequests * (1 - this.config.targetAvailability));
    const consumed = totalErrors;
    const remaining = Math.max(0, allowedErrors - consumed);
    const percentageRemaining = allowedErrors > 0 ? (remaining / allowedErrors) * 100 : 0;

    return {
      totalBudget: allowedErrors,
      consumed,
      remaining,
      percentageRemaining,
    };
  }

  /** Get current SLI */
  getSLI(): { availability: number; latencyP50: number; latencyP95: number; latencyP99: number } {
    const recent = this.measurements.slice(-10);
    if (recent.length === 0) return { availability: 1, latencyP50: 0, latencyP95: 0, latencyP99: 0 };

    const totalReqs = recent.reduce((s, m) => s + m.totalRequests, 0);
    const totalErrs = recent.reduce((s, m) => s + m.errorRequests, 0);
    const p50s = recent.map((m) => m.latencyP50).sort((a, b) => a - b);
    const p95s = recent.map((m) => m.latencyP95).sort((a, b) => a - b);
    const p99s = recent.map((m) => m.latencyP99).sort((a, b) => a - b);

    return {
      availability: totalReqs > 0 ? (totalReqs - totalErrs) / totalReqs : 1,
      latencyP50: p50s[Math.floor(p50s.length * 0.5)] || 0,
      latencyP95: p95s[Math.floor(p95s.length * 0.5)] || 0,
      latencyP99: p99s[Math.floor(p99s.length * 0.5)] || 0,
    };
  }

  /** Check if error budget is exhausted */
  isBudgetExhausted(): boolean {
    return this.getRemainingBudget().remaining <= 0;
  }

  /** Get SLO config */
  getConfig(): SLOConfig {
    return { ...this.config };
  }

  // Call this periodically (e.g., every 5 minutes)
  get pendingMeasurement(): boolean {
    return Date.now() - this.windowStart >= this.config.sliWindowMs;
  }
}

// =============================================================================
// Health Check Registry
// =============================================================================

export interface HealthCheck {
  name: string;
  check: () => Promise<HealthCheckResult>;
  timeoutMs: number;
  critical: boolean;
}

export interface HealthCheckResult {
  healthy: boolean;
  message: string;
  latencyMs: number;
  metadata?: Record<string, unknown>;
}

export class HealthRegistry {
  private checks: Map<string, HealthCheck> = new Map();
  private results: Map<string, HealthCheckResult> = new Map();
  private interval: ReturnType<typeof setInterval> | null = null;

  register(check: HealthCheck): void {
    this.checks.set(check.name, check);
  }

  unregister(name: string): void {
    this.checks.delete(name);
    this.results.delete(name);
  }

  async runCheck(name: string): Promise<HealthCheckResult> {
    const check = this.checks.get(name);
    if (!check) return { healthy: false, message: `Check not found: ${name}`, latencyMs: 0 };

    const start = Date.now();
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), check.timeoutMs);

      const result = await Promise.race([
        check.check(),
        new Promise<never>((_, reject) => {
          setTimeout(() => reject(new Error(`Health check "${name}" timed out after ${check.timeoutMs}ms`)), check.timeoutMs);
        }),
      ]);

      clearTimeout(timeout);
      const latency = Date.now() - start;
      const finalResult = { ...result, latencyMs: latency };
      this.results.set(name, finalResult);
      return finalResult;
    } catch (err: any) {
      const finalResult: HealthCheckResult = {
        healthy: false,
        message: err.message || 'Health check failed',
        latencyMs: Date.now() - start,
      };
      this.results.set(name, finalResult);
      return finalResult;
    }
  }

  async runAll(): Promise<{ healthy: boolean; results: HealthCheckResult[]; criticalFailures: string[] }> {
    const results: HealthCheckResult[] = [];
    const criticalFailures: string[] = [];

    for (const [name, check] of this.checks) {
      const result = await this.runCheck(name);
      results.push(result);
      if (!result.healthy && check.critical) {
        criticalFailures.push(name);
      }
    }

    return {
      healthy: criticalFailures.length === 0,
      results,
      criticalFailures,
    };
  }

  getResult(name: string): HealthCheckResult | undefined {
    return this.results.get(name);
  }

  getAllResults(): Map<string, HealthCheckResult> {
    return new Map(this.results);
  }

  getOverallHealth(): { healthy: boolean; criticalFailures: string[] } {
    const criticalFailures: string[] = [];
    for (const [name, check] of this.checks) {
      const result = this.results.get(name);
      if (check.critical && (!result || !result.healthy)) {
        criticalFailures.push(name);
      }
    }
    return { healthy: criticalFailures.length === 0, criticalFailures };
  }

  startPeriodicChecks(intervalMs = 30000): void {
    if (this.interval) return;
    this.interval = setInterval(() => { this.runAll().catch(() => {}); }, intervalMs);
  }

  stopPeriodicChecks(): void {
    if (this.interval) {
      clearInterval(this.interval);
      this.interval = null;
    }
  }
}

// =============================================================================
// Recovery Checkpoint — for workflow/process recovery
// =============================================================================

export interface Checkpoint {
  id: string;
  processId: string;
  state: Record<string, unknown>;
  createdAt: number;
  metadata?: Record<string, unknown>;
}

export class RecoveryCheckpointManager {
  private checkpoints: Map<string, Checkpoint> = new Map();
  private processCheckpoints: Map<string, string[]> = new Map(); // processId -> checkpointIds

  /** Save a checkpoint for a process */
  saveCheckpoint(processId: string, state: Record<string, unknown>, metadata?: Record<string, unknown>): string {
    const cpId = `cp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const checkpoint: Checkpoint = {
      id: cpId,
      processId,
      state,
      createdAt: Date.now(),
      metadata,
    };

    this.checkpoints.set(cpId, checkpoint);

    if (!this.processCheckpoints.has(processId)) {
      this.processCheckpoints.set(processId, []);
    }
    this.processCheckpoints.get(processId)!.push(cpId);

    // Keep max 10 checkpoints per process
    const cps = this.processCheckpoints.get(processId)!;
    while (cps.length > 10) {
      const oldCpId = cps.shift()!;
      this.checkpoints.delete(oldCpId);
    }

    return cpId;
  }

  /** Restore the latest checkpoint for a process */
  restoreLatestCheckpoint(processId: string): Checkpoint | null {
    const cpIds = this.processCheckpoints.get(processId);
    if (!cpIds || cpIds.length === 0) return null;

    const latestId = cpIds[cpIds.length - 1];
    return this.checkpoints.get(latestId) || null;
  }

  /** Get all checkpoints for a process */
  getProcessCheckpoints(processId: string): Checkpoint[] {
    const cpIds = this.processCheckpoints.get(processId) || [];
    return cpIds.map((id) => this.checkpoints.get(id)).filter((cp): cp is Checkpoint => cp !== undefined);
  }

  /** Clear checkpoints for a process */
  clearProcessCheckpoints(processId: string): void {
    const cpIds = this.processCheckpoints.get(processId) || [];
    for (const id of cpIds) this.checkpoints.delete(id);
    this.processCheckpoints.delete(processId);
  }
}

// =============================================================================
// Idempotency Helper
// =============================================================================

export class IdempotencyGuard {
  private keys: Map<string, { result: unknown; expiresAt: number }> = new Map();
  private ttlMs: number;

  constructor(ttlMs = 3600000) {
    this.ttlMs = ttlMs; // 1 hour default
  }

  /** Check if a key has already been processed */
  hasProcessed(key: string): boolean {
    this.prune();
    return this.keys.has(key);
  }

  /** Get cached result for an idempotency key */
  getResult<T>(key: string): T | null {
    this.prune();
    const entry = this.keys.get(key);
    return entry ? (entry.result as T) : null;
  }

  /** Mark a key as processed with its result */
  markProcessed(key: string, result: unknown): void {
    this.keys.set(key, { result, expiresAt: Date.now() + this.ttlMs });
    this.prune();
  }

  /** Generate an idempotency key from request parameters */
  static generateKey(prefix: string, ...parts: string[]): string {
    const content = parts.join(':');
    let hash = 0;
    for (let i = 0; i < content.length; i++) {
      const char = content.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash |= 0;
    }
    return `${prefix}:${Math.abs(hash).toString(36)}`;
  }

  private prune(): void {
    const now = Date.now();
    for (const [key, entry] of this.keys) {
      if (entry.expiresAt <= now) this.keys.delete(key);
    }
  }
}

// =============================================================================
// Transaction Compensator — Saga pattern support
// =============================================================================

export interface SagaStep {
  name: string;
  execute: () => Promise<void>;
  compensate: () => Promise<void>;
  compensated?: boolean;
}

export function createSaga(steps: SagaStep[]): {
  execute: () => Promise<void>;
  compensate: () => Promise<void>;
  executedSteps: string[];
} {
  const executedSteps: string[] = [];

  const execute = async (): Promise<void> => {
    for (const step of steps) {
      try {
        await step.execute();
        executedSteps.push(step.name);
      } catch (err: any) {
        // Compensate all completed steps
        await compensate();
        throw new Error(`Saga failed at step "${step.name}": ${err.message}. All previous steps compensated.`);
      }
    }
  };

  const compensate = async (): Promise<void> => {
    const toCompensate = [...executedSteps].reverse();
    for (const stepName of toCompensate) {
      const step = steps.find((s) => s.name === stepName);
      if (step && !step.compensated) {
        try {
          await step.compensate();
          step.compensated = true;
        } catch (err: any) {
          console.error(`[Saga] Compensation failed for "${stepName}": ${err.message}`);
        }
      }
    }
  };

  return { execute, compensate, executedSteps };
}

// =============================================================================
// Graceful Degradation Manager
// =============================================================================

export type DegradationLevel = 'full' | 'reduced' | 'minimal' | 'emergency';

export interface DegradationPolicy {
  level: DegradationLevel;
  /** Features that are disabled at this level */
  disabledFeatures: string[];
  /** Models to use at this level (cheapest) */
  modelOverride?: string;
  /** Whether agent fallback chains are enabled */
  fallbackEnabled: boolean;
  /** Max response time target in ms */
  maxResponseTimeMs: number;
}

export const DEGRADATION_POLICIES: Record<DegradationLevel, DegradationPolicy> = {
  full: {
    level: 'full',
    disabledFeatures: [],
    fallbackEnabled: true,
    maxResponseTimeMs: 30000,
  },
  reduced: {
    level: 'reduced',
    disabledFeatures: ['graph-reasoning', 'federation', 'experiments'],
    modelOverride: 'deepseek-chat',
    fallbackEnabled: true,
    maxResponseTimeMs: 15000,
  },
  minimal: {
    level: 'minimal',
    disabledFeatures: ['graph-reasoning', 'federation', 'experiments', 'memory-search', 'skills-chaining'],
    modelOverride: 'deepseek-chat',
    fallbackEnabled: false,
    maxResponseTimeMs: 10000,
  },
  emergency: {
    level: 'emergency',
    disabledFeatures: ['graph-reasoning', 'federation', 'experiments', 'memory', 'skills', 'swarm', 'cost-governance'],
    modelOverride: 'deepseek-chat',
    fallbackEnabled: false,
    maxResponseTimeMs: 5000,
  },
};

export class GracefulDegradationManager {
  private currentLevel: DegradationLevel = 'full';
  private healthRegistry: HealthRegistry;

  constructor(healthRegistry: HealthRegistry) {
    this.healthRegistry = healthRegistry;
  }

  getPolicy(): DegradationPolicy {
    return DEGRADATION_POLICIES[this.currentLevel];
  }

  getLevel(): DegradationLevel { return this.currentLevel; }

  isFeatureEnabled(feature: string): boolean {
    return !this.getPolicy().disabledFeatures.includes(feature);
  }

  /** Auto-detect degradation level based on health checks */
  autoDegrade(): DegradationLevel {
    const health = this.healthRegistry.getOverallHealth();
    if (health.criticalFailures.length > 0) {
      const criticalCount = health.criticalFailures.length;
      if (criticalCount >= 3) this.currentLevel = 'emergency';
      else if (criticalCount >= 2) this.currentLevel = 'minimal';
      else this.currentLevel = 'reduced';
    } else {
      this.currentLevel = 'full';
    }
    return this.currentLevel;
  }

  setLevel(level: DegradationLevel): void {
    this.currentLevel = level;
  }

  getModelOverride(): string | undefined {
    return this.getPolicy().modelOverride;
  }

  shouldUseFallback(): boolean {
    return this.getPolicy().fallbackEnabled;
  }
}
