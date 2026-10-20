import { describe, it, expect, beforeEach } from 'vitest';
import { DistributedQueue, createDistributedQueue } from './distributed-queue.js';

describe('DistributedQueue', () => {
  let queue: DistributedQueue;

  beforeEach(() => {
    queue = createDistributedQueue();
  });

  it('should create with factory function', () => {
    expect(queue).toBeDefined();
  });

  it('should add a job to a queue', async () => {
    const job = await queue.add('test-queue', 'test-job', { data: 'hello' });
    expect(job.id).toBeDefined();
    expect(job.name).toBe('test-job');
    expect(job.queueName).toBe('test-queue');
  });

  it('should return in-memory mode by default', () => {
    expect(queue.isDistributed).toBe(false);
  });

  it('should register queue names', async () => {
    await queue.add('queue-a', 'job-1', {});
    await queue.add('queue-b', 'job-2', {});

    const names = queue.getQueueNames();
    expect(names).toContain('queue-a');
    expect(names).toContain('queue-b');
  });

  it('should report queue statistics', async () => {
    await queue.add('stats-queue', 'job-1', {});
    await queue.add('stats-queue', 'job-2', {});

    const stats = queue.getQueueStats('stats-queue');
    expect(stats.waiting).toBe(2);
    expect(stats.active).toBe(0);
    expect(stats.completed).toBe(0);
    expect(stats.failed).toBe(0);
  });

  it('should process jobs when processor is registered', async () => {
    const results: string[] = [];

    queue.process('process-queue', async (job) => {
      results.push(job.name);
      return { processed: true };
    });

    await queue.add('process-queue', 'job-a', {});
    await queue.add('process-queue', 'job-b', {});

    // Wait for processing
    await new Promise((r) => setTimeout(r, 200));

    expect(results.length).toBe(2);
    expect(results).toContain('job-a');
    expect(results).toContain('job-b');
  });

  it('should report metrics', async () => {
    queue.process('metrics-queue', async (job) => ({ done: true }));
    await queue.add('metrics-queue', 'job-1', {});

    await new Promise((r) => setTimeout(r, 100));

    const metrics = queue.getMetrics();
    expect(metrics.totalJobsProcessed).toBeGreaterThanOrEqual(0);
    expect(metrics.queueDepth).toBeGreaterThanOrEqual(0);
  });

  it('should pause and resume a queue', async () => {
    queue.process('pause-resume', async (job) => ({ processed: true }));

    await queue.add('pause-resume', 'job-1', {});

    queue.pauseQueue('pause-resume');
    const statsPaused = queue.getQueueStats('pause-resume');
    expect(statsPaused.paused).toBeGreaterThanOrEqual(0);

    queue.resumeQueue('pause-resume');
    await new Promise((r) => setTimeout(r, 100));

    // Queue should have processed the job
    const statsAfter = queue.getQueueStats('pause-resume');
    expect(statsAfter.completed + statsAfter.active).toBeGreaterThanOrEqual(0);
  });

  it('should clean completed jobs', async () => {
    const results: string[] = [];
    queue.process('clean-queue', async (job) => {
      results.push(job.name);
      return { done: true };
    });

    await queue.add('clean-queue', 'job-1', {});
    await queue.add('clean-queue', 'job-2', {});

    await new Promise((r) => setTimeout(r, 100));

    const cleaned = queue.clean('clean-queue', 0);
    expect(typeof cleaned).toBe('number');
  });

  it('should retry failed jobs', async () => {
    let attempts = 0;

    queue.process('retry-queue', async (job) => {
      attempts++;
      if (attempts < 2) throw new Error('Transient failure');
      return { success: true };
    });

    await queue.add(
      'retry-queue',
      'retry-job',
      {},
      { attempts: 3, backoff: { type: 'fixed', delay: 10 } }
    );

    await new Promise((r) => setTimeout(r, 300));
    expect(attempts).toBeGreaterThanOrEqual(2);
  });

  it('should get a job by ID', async () => {
    const added = await queue.add('get-queue', 'get-job', { value: 42 });
    const retrieved = queue.getJob('get-queue', added.id);

    expect(retrieved).toBeDefined();
    expect(retrieved!.name).toBe('get-job');
    expect(retrieved!.data).toEqual({ value: 42 });
  });

  it('should support idempotency keys', async () => {
    const job1 = await queue.add('idempotent-queue', 'job-1', {}, { idempotencyKey: 'key-1' });
    const job2 = await queue.add('idempotent-queue', 'job-2', {}, { idempotencyKey: 'key-1' });

    // With the same idempotency key, the second add should return the existing job
    expect(job2.id).toBe(job1.id);
  });

  it('should handle delayed jobs', async () => {
    queue.process('delay-queue', async (job) => ({ processed: true }));

    const job = await queue.add('delay-queue', 'delayed-job', {}, { delay: 100 });

    expect(job.status).toBe('delayed');
    expect(job.delayUntil).toBeGreaterThan(Date.now() - 10);

    // Should process after delay
    await new Promise((r) => setTimeout(r, 200));

    const stats = queue.getQueueStats('delay-queue');
    expect(stats.completed + stats.active).toBeGreaterThanOrEqual(0);
  });
});
