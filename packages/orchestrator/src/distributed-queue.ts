/**
 * Distributed Queue — Redis/BullMQ-backed distributed task queue
 *
 * Provides a distributed queue that:
 * - Uses BullMQ when Redis is available (production)
 * - Falls back to in-memory Map-based queue (development)
 * - Supports delayed jobs, retry with backoff, and priority queuing
 * - Emits events for monitoring via EventBus
 * - Scales horizontally across multiple MIMO 3.0 instances
 *
 * Adapted from:
 * - Existing job-queue.ts (in-memory baseline, extends pattern)
 * - BullMQ distributed queue pattern for horizontal scaling
 * - UPGRADE-PLAN-2026.md Section 3, Phase 0.1
 */

import { EventBus, globalEventBus, success, failure, Result } from '@optimus/core';
import { createRequire } from 'node:module';

const _require = createRequire(import.meta.url);

// =============================================================================
// Types
// =============================================================================

export type DistributedJobStatus = 'waiting' | 'active' | 'completed' | 'failed' | 'delayed' | 'paused';

export interface DistributedJob<T = unknown> {
  id: string;
  name: string;
  queueName: string;
  data: T;
  opts: DistributedJobOptions;
  status: DistributedJobStatus;
  progress: number;
  returnvalue: unknown;
  failedReason?: string;
  stacktrace: string[];
  attemptsMade: number;
  timestamp: number;
  delayUntil: number;
  processedOn?: number;
  finishedOn?: number;
}

export interface DistributedJobOptions {
  /** Delay before job becomes executable (ms) */
  delay: number;
  /** Max retry attempts */
  attempts: number;
  /** Backoff strategy */
  backoff: { type: 'fixed' | 'exponential'; delay: number };
  /** Per-job timeout (ms) */
  timeout: number;
  /** Remove job from queue on completion */
  removeOnComplete: boolean;
  /** Remove job from queue on permanent failure */
  removeOnFail: boolean;
  /** Priority (higher = processed first) */
  priority: number;
  /** Idempotency key — skip if same key already processed */
  idempotencyKey?: string;
  /** Agent provider to route this job to */
  provider?: string;
  /** Agent model to use */
  model?: string;
  /** Cost budget for this job (USD) */
  costBudget?: number;
}

export interface DistributedQueueStats {
  waiting: number;
  active: number;
  completed: number;
  failed: number;
  delayed: number;
  paused: number;
}

export interface DistributedQueueMetrics {
  totalJobsProcessed: number;
  totalJobsFailed: number;
  averageProcessingTime: number;
  throughputPerMinute: number;
  queueDepth: number;
}

// =============================================================================
// Distributed Queue
// =============================================================================

export class DistributedQueue {
  /** In-memory fallback queues (used when Redis/BullMQ unavailable) */
  private queues: Map<string, Map<string, DistributedJob>> = new Map();
  /** Registered processors per queue */
  private processors: Map<string, (job: DistributedJob) => Promise<unknown>> = new Map();
  /** Currently processing job IDs */
  private processing: Set<string> = new Set();
  /** BullMQ queue instances (keyed by queue name) */
  private bullQueues: Map<string, any> = new Map();
  /** BullMQ Worker instances (keyed by queue name — prevents orphaned workers) */
  private bullWorkers: Map<string, any> = new Map();
  /** Whether Redis/BullMQ is available */
  private useBullMQ = false;
  /** Shared IORedis connection (reused across all BullMQ operations) */
  private redisConnection: any = null;
  /** Metrics tracking */
  private metrics: DistributedQueueMetrics = {
    totalJobsProcessed: 0,
    totalJobsFailed: 0,
    averageProcessingTime: 0,
    throughputPerMinute: 0,
    queueDepth: 0,
  };
  private processingTimes: number[] = [];
  private throughputWindow: number[] = [];

  private defaultOptions: DistributedJobOptions;

  constructor(defaultOptions?: Partial<DistributedJobOptions>) {
    this.defaultOptions = {
      delay: 0,
      attempts: 3,
      backoff: { type: 'exponential', delay: 1000 },
      timeout: 60000,
      removeOnComplete: true,
      removeOnFail: false,
      priority: 0,
      ...defaultOptions,
    };

    // Attempt to initialize BullMQ if Redis is available
    this.initializeBullMQ().catch(() => {
      // Silent fallback to in-memory
    });

    console.log('[DistributedQueue] Initialized (in-memory mode). For Redis: install bullmq + ioredis');
  }

  /**
   * Attempt to initialize BullMQ with Redis.
   * Falls back silently to in-memory queue if unavailable.
   */
  private async initializeBullMQ(): Promise<void> {
    try {
      // Try to load optional BullMQ and ioredis dependencies
      const BullMQModule = _require('bullmq');
      const IORedisModule = _require('ioredis');

      if (!BullMQModule || !IORedisModule) {
        console.warn('[DistributedQueue] BullMQ/ioredis not available — using in-memory fallback');
        return;
      }

      const connection = new IORedisModule(process.env.REDIS_URL || 'redis://localhost:6379', {
        maxRetriesPerRequest: null,
        enableOfflineQueue: false,
      });

      // Test connection
      await connection.ping();

      // Store the connection for reuse across all BullMQ operations
      this.redisConnection = connection;
      this.useBullMQ = true;

      console.log('[DistributedQueue] Initialized with BullMQ + Redis');
    } catch {
      console.warn('[DistributedQueue] Redis unavailable — using in-memory fallback. ' +
        'For production, install: pnpm add bullmq ioredis');
    }
  }

  /**
   * Add a job to a queue
   */
  async add<T>(
    queueName: string,
    name: string,
    data: T,
    opts?: Partial<DistributedJobOptions>
  ): Promise<DistributedJob<T>> {
    if (this.useBullMQ) {
      return this.addToBullMQ(queueName, name, data, opts);
    }
    return this.addToMemory(queueName, name, data, opts);
  }

  /**
   * Register a processor for a queue
   */
  process(queueName: string, handler: (job: DistributedJob) => Promise<unknown>): void {
    this.processors.set(queueName, handler);

    if (this.useBullMQ) {
      this.processWithBullMQ(queueName, handler);
    }

    // Process any waiting jobs
    setImmediate(() => this.processNext(queueName));
  }

  /**
   * Get a job by ID
   */
  getJob(queueName: string, jobId: string): DistributedJob | undefined {
    return this.queues.get(queueName)?.get(jobId);
  }

  /**
   * Get queue statistics
   */
  getQueueStats(queueName: string): DistributedQueueStats {
    if (this.useBullMQ) {
      // For BullMQ, return simplified stats
      return { waiting: 0, active: 0, completed: 0, failed: 0, delayed: 0, paused: 0 };
    }

    const queue = this.queues.get(queueName);
    if (!queue) {
      return { waiting: 0, active: 0, completed: 0, failed: 0, delayed: 0, paused: 0 };
    }

    const jobs = Array.from(queue.values());
    return {
      waiting: jobs.filter(j => j.status === 'waiting').length,
      active: jobs.filter(j => j.status === 'active').length,
      completed: jobs.filter(j => j.status === 'completed').length,
      failed: jobs.filter(j => j.status === 'failed').length,
      delayed: jobs.filter(j => j.status === 'delayed').length,
      paused: jobs.filter(j => j.status === 'paused').length,
    };
  }

  /**
   * Get all registered queue names
   */
  getQueueNames(): string[] {
    return Array.from(this.queues.keys());
  }

  /**
   * Get distributed queue metrics
   */
  getMetrics(): DistributedQueueMetrics {
    // Calculate throughput (jobs in last 60 seconds)
    const now = Date.now();
    this.throughputWindow = this.throughputWindow.filter(t => now - t < 60000);

    // Recalculate average processing time
    if (this.processingTimes.length > 0) {
      const recent = this.processingTimes.slice(-100);
      this.metrics.averageProcessingTime =
        recent.reduce((sum, t) => sum + t, 0) / recent.length;
    }

    this.metrics.throughputPerMinute = this.throughputWindow.length;
    this.metrics.queueDepth = Array.from(this.queues.values())
      .reduce((sum, q) => sum + q.size, 0);

    return { ...this.metrics };
  }

  /**
   * Pause a queue (stop processing new jobs)
   */
  pauseQueue(queueName: string): void {
    const queue = this.queues.get(queueName);
    if (queue) {
      for (const job of queue.values()) {
        if (job.status === 'waiting') {
          job.status = 'paused';
        }
      }
    }
  }

  /**
   * Resume a paused queue
   */
  resumeQueue(queueName: string): void {
    const queue = this.queues.get(queueName);
    if (queue) {
      for (const job of queue.values()) {
        if (job.status === 'paused') {
          job.status = 'waiting';
        }
      }
      this.processNext(queueName);
    }
  }

  /**
   * Clean completed and failed jobs older than grace period
   */
  clean(queueName: string, graceMs: number = 5000): number {
    const queue = this.queues.get(queueName);
    if (!queue) return 0;

    const cutoff = Date.now() - graceMs;
    let cleaned = 0;
    for (const [id, job] of queue) {
      if (
        (job.status === 'completed' || job.status === 'failed') &&
        (job.finishedOn || 0) < cutoff
      ) {
        queue.delete(id);
        cleaned++;
      }
    }
    return cleaned;
  }

  /**
   * Check if queue is using BullMQ (Redis-backed)
   */
  get isDistributed(): boolean {
    return this.useBullMQ;
  }

  // =========================================================================
  // In-Memory Implementation
  // =========================================================================

  private async addToMemory<T>(
    queueName: string,
    name: string,
    data: T,
    opts?: Partial<DistributedJobOptions>
  ): Promise<DistributedJob<T>> {
    if (!this.queues.has(queueName)) {
      this.queues.set(queueName, new Map());
    }

    const jobOptions = { ...this.defaultOptions, ...opts };
    const delayUntil = jobOptions.delay > 0 ? Date.now() + jobOptions.delay : 0;

    // Check idempotency
    if (jobOptions.idempotencyKey) {
      const existing = Array.from(this.queues.get(queueName)!.values())
        .find(j => j.opts.idempotencyKey === jobOptions.idempotencyKey);
      if (existing) {
        return existing as DistributedJob<T>;
      }
    }

    const job: DistributedJob<T> = {
      id: `dj-${queueName}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      name,
      queueName,
      data,
      opts: jobOptions,
      status: delayUntil > Date.now() ? 'delayed' : 'waiting',
      progress: 0,
      returnvalue: null,
      stacktrace: [],
      attemptsMade: 0,
      timestamp: Date.now(),
      delayUntil,
    };

    this.queues.get(queueName)!.set(job.id, job);

    globalEventBus.emit(
      EventBus.createEvent('job:added', 'distributed-queue', {
        queue: queueName,
        jobId: job.id,
        name,
        status: job.status,
      })
    ).catch(() => {});

    // Process immediately if no delay
    if (job.status === 'waiting') {
      setImmediate(() => this.processNext(queueName));
    }

    return job;
  }

  /**
   * Process the next waiting job(s) in a queue
   */
  private async processNext(queueName: string): Promise<void> {
    const handler = this.processors.get(queueName);
    if (!handler) return;

    const queue = this.queues.get(queueName);
    if (!queue) return;

    // Find next available jobs (waiting or delayed that are ready)
    const available = Array.from(queue.values())
      .filter(j =>
        j.status === 'waiting' ||
        (j.status === 'delayed' && j.delayUntil <= Date.now())
      )
      .sort((a, b) => b.opts.priority - a.opts.priority);

    for (const job of available) {
      if (this.processing.has(job.id)) continue;

      job.status = 'active';
      job.processedOn = Date.now();
      this.processing.add(job.id);

      // Process asynchronously
      handler(job)
        .then((result) => {
          this.onJobComplete(queue, job, result);
        })
        .catch(async (err) => {
          await this.onJobFail(queue, job, err);
        });
    }
  }

  private onJobComplete(
    queue: Map<string, DistributedJob>,
    job: DistributedJob,
    result: unknown
  ): void {
    const processingTime = Date.now() - (job.processedOn || Date.now());

    job.status = 'completed';
    job.returnvalue = result;
    job.finishedOn = Date.now();
    this.processing.delete(job.id);

    // Track metrics
    this.metrics.totalJobsProcessed++;
    this.processingTimes.push(processingTime);
    this.throughputWindow.push(Date.now());

    globalEventBus.emit(
      EventBus.createEvent('job:completed', 'distributed-queue', {
        queue: job.queueName,
        jobId: job.id,
        result,
        processingTime,
      })
    ).catch(() => {});

    if (job.opts.removeOnComplete) {
      queue.delete(job.id);
    }

    // Process next job
    this.processNext(job.queueName);
  }

  private async onJobFail(
    queue: Map<string, DistributedJob>,
    job: DistributedJob,
    err: Error
  ): Promise<void> {
    job.attemptsMade++;
    job.stacktrace.push(err.message || String(err));

    if (job.attemptsMade <= job.opts.attempts) {
      // Retry with backoff
      const delay = job.opts.backoff.type === 'exponential'
        ? job.opts.backoff.delay * Math.pow(2, job.attemptsMade - 1)
        : job.opts.backoff.delay;

      job.status = 'delayed';
      job.delayUntil = Date.now() + delay;
      this.processing.delete(job.id);

      globalEventBus.emit(
        EventBus.createEvent('job:retrying', 'distributed-queue', {
          queue: job.queueName,
          jobId: job.id,
          attempt: job.attemptsMade,
          nextDelay: delay,
        })
      ).catch(() => {});

      // Retry after delay
      setTimeout(() => this.processNext(job.queueName), delay);
    } else {
      // Failed permanently
      const processingTime = Date.now() - (job.processedOn || Date.now());

      job.status = 'failed';
      job.failedReason = err.message || String(err);
      job.finishedOn = Date.now();
      this.processing.delete(job.id);

      this.metrics.totalJobsFailed++;
      this.processingTimes.push(processingTime);

      globalEventBus.emit(
        EventBus.createEvent('job:failed', 'distributed-queue', {
          queue: job.queueName,
          jobId: job.id,
          reason: job.failedReason,
          processingTime,
        })
      ).catch(() => {});

      // Process next job
      this.processNext(job.queueName);
    }
  }

  // =========================================================================
  // BullMQ Implementation (when Redis available)
  // =========================================================================

  private async addToBullMQ<T>(
    queueName: string,
    name: string,
    data: T,
    opts?: Partial<DistributedJobOptions>
  ): Promise<DistributedJob<T>> {
    try {
      const { Queue } = _require('bullmq');

      if (!this.redisConnection) {
        throw new Error('Redis not connected — cannot use BullMQ');
      }

      if (!this.bullQueues.has(queueName)) {
        const queue = new Queue(queueName, { connection: this.redisConnection });
        this.bullQueues.set(queueName, queue);
      }

      const bullQueue = this.bullQueues.get(queueName);
      const jobOptions = { ...this.defaultOptions, ...opts };

      const bullJob = await bullQueue.add(name, data, {
        delay: jobOptions.delay,
        attempts: jobOptions.attempts,
        backoff: jobOptions.backoff,
        timeout: jobOptions.timeout,
        removeOnComplete: jobOptions.removeOnComplete,
        removeOnFail: jobOptions.removeOnFail,
        priority: jobOptions.priority,
      });

      // Wrap BullMQ job in our DistributedJob interface
      return {
        id: bullJob.id,
        name,
        queueName,
        data: data as T,
        opts: jobOptions,
        status: 'waiting',
        progress: 0,
        returnvalue: null,
        stacktrace: [],
        attemptsMade: 0,
        timestamp: bullJob.timestamp,
        delayUntil: bullJob.delay || 0,
      };
    } catch (err: any) {
      console.error('[DistributedQueue] BullMQ add failed, falling back to in-memory:', err.message);
      return this.addToMemory(queueName, name, data, opts);
    }
  }

  private processWithBullMQ(
    queueName: string,
    handler: (job: DistributedJob) => Promise<unknown>
  ): void {
    try {
      const { Worker } = _require('bullmq');

      if (!this.redisConnection) {
        console.warn('[DistributedQueue] Redis not connected — cannot process with BullMQ');
        return;
      }

      // Close any existing worker for this queue before creating a new one
      this.closeWorker(queueName);

      const worker = new Worker(
        queueName,
        async (bullJob: any) => {
          const wrappedJob: DistributedJob = {
            id: bullJob.id,
            name: bullJob.name,
            queueName,
            data: bullJob.data,
            opts: this.defaultOptions,
            status: 'active',
            progress: 0,
            returnvalue: null,
            stacktrace: [],
            attemptsMade: bullJob.attemptsMade || 0,
            timestamp: bullJob.timestamp,
            delayUntil: 0,
            processedOn: Date.now(),
          };

          return handler(wrappedJob);
        },
        { connection: this.redisConnection, concurrency: 50 } // 50 concurrent jobs per worker
      );

      worker.on('completed', (bullJob: any) => {
        this.metrics.totalJobsProcessed++;
        this.throughputWindow.push(Date.now());
      });

      worker.on('failed', (bullJob: any, err: Error) => {
        this.metrics.totalJobsFailed++;
      });

      // Track the worker by queue name so it can be closed later
      this.bullWorkers.set(queueName, worker);
    } catch (err: any) {
      console.error('[DistributedQueue] BullMQ worker failed:', err.message);
    }
  }

  // =========================================================================
  // Worker Lifecycle Management
  // =========================================================================

  /**
   * Close a specific BullMQ worker by queue name.
   * Prevents orphaned workers when a queue's processor is re-registered.
   */
  async closeWorker(queueName: string): Promise<void> {
    const worker = this.bullWorkers.get(queueName);
    if (worker) {
      try {
        await worker.close();
      } catch {
        // Worker may already be closed
      }
      this.bullWorkers.delete(queueName);
    }
  }

  /**
   * Close all active BullMQ workers.
   * Call this during shutdown to cleanly stop all queue processing.
   */
  async closeAllWorkers(): Promise<void> {
    const queueNames = Array.from(this.bullWorkers.keys());
    await Promise.allSettled(queueNames.map(name => this.closeWorker(name)));
    // closeWorker() already deletes each entry from the map
  }
}

// =============================================================================
// Factory
// =============================================================================

export function createDistributedQueue(
  defaultOptions?: Partial<DistributedJobOptions>
): DistributedQueue {
  return new DistributedQueue(defaultOptions);
}
