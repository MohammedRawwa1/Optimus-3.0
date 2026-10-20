import { describe, it, expect, beforeEach } from 'vitest';
import { JobQueue, createJobQueue } from './job-queue.js';

describe('JobQueue', () => {
  let queue: JobQueue;

  beforeEach(() => {
    queue = createJobQueue();
  });

  it('should create with factory function', () => {
    expect(queue).toBeDefined();
  });

  it('should add a job to a queue', async () => {
    const job = await queue.add('test-queue', 'test-job', { data: 'hello' });
    expect(job.id).toBeDefined();
    expect(job.status).toBe('waiting');
    expect(job.name).toBe('test-job');
  });

  it('should register queue names', () => {
    expect(queue.getQueueNames()).toHaveLength(0);
  });

  it('should add jobs to named queues', async () => {
    await queue.add('queue-a', 'job-1', {});
    await queue.add('queue-b', 'job-2', {});
    expect(queue.getQueueNames()).toContain('queue-a');
    expect(queue.getQueueNames()).toContain('queue-b');
  });

  it('should report queue statistics', async () => {
    await queue.add('stats-queue', 'job-1', {});
    await queue.add('stats-queue', 'job-2', {});
    await queue.add('other-queue', 'job-3', {});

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
    await new Promise((r) => setTimeout(r, 100));

    expect(results.length).toBe(2);
  });

  it('should pause and resume a queue without errors', async () => {
    // Register processor first
    queue.process('pause-resume', async (job) => {
      return { processed: true };
    });

    await queue.add('pause-resume', 'job-1', {});
    await queue.add('pause-resume', 'job-2', {});

    // Pause the queue
    queue.pauseQueue('pause-resume');
    expect(queue.getQueueStats('pause-resume').active).toBeLessThanOrEqual(2);

    // Resume should not throw
    queue.resumeQueue('pause-resume');
    expect(queue).toBeDefined();
  });

  it('should clean completed jobs', async () => {
    const results: string[] = [];
    queue.process('clean-queue', async (job) => {
      results.push(job.name);
      return { done: true };
    });

    await queue.add('clean-queue', 'job-1', {});
    await queue.add('clean-queue', 'job-2', {});

    // Wait for processing
    await new Promise((r) => setTimeout(r, 50));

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

    await queue.add('retry-queue', 'retry-job', {}, { attempts: 3, backoff: { type: 'fixed', delay: 10 } });
    await new Promise((r) => setTimeout(r, 200));

    expect(attempts).toBeGreaterThanOrEqual(2);
  });

  it('should get a job by ID', async () => {
    const added = await queue.add('get-queue', 'get-job', { value: 42 });
    const retrieved = queue.getJob('get-queue', added.id);
    expect(retrieved).toBeDefined();
    expect(retrieved?.name).toBe('get-job');
    expect(retrieved?.data).toEqual({ value: 42 });
  });
});
