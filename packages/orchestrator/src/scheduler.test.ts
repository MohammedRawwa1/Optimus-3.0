import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  JobScheduler,
  parseCronField,
  parseCron,
  nextCronTime,
  computeNextRun,
  type ScheduledJob,
} from './scheduler.js';

function tmpStore(): string {
  return path.join(os.tmpdir(), `optimus-jobs-${Date.now()}-${Math.random().toString(36).slice(2)}.json`);
}

describe('cron parsing', () => {
  it('parses wildcards, ranges, steps, and lists', () => {
    expect([...parseCronField('*', 0, 5)]).toEqual([0, 1, 2, 3, 4, 5]);
    expect([...parseCronField('1-3', 0, 10)]).toEqual([1, 2, 3]);
    expect([...parseCronField('*/15', 0, 59)]).toEqual([0, 15, 30, 45]);
    expect([...parseCronField('1,5,9', 0, 10)].sort((a, b) => a - b)).toEqual([1, 5, 9]);
    expect([...parseCronField('10-20/5', 0, 59)]).toEqual([10, 15, 20]);
  });

  it('rejects malformed fields', () => {
    expect(() => parseCronField('abc', 0, 5)).toThrow();
    expect(() => parseCronField('9-2', 0, 5)).toThrow();
    expect(() => parseCron('* * *')).toThrow();
  });

  it('finds the next matching minute', () => {
    const from = new Date('2024-03-10T10:02:30');
    const next = nextCronTime('*/5 * * * *', from);
    expect(next.getMinutes()).toBe(5);
    expect(next.getHours()).toBe(10);
  });

  it('handles a specific daily time', () => {
    const from = new Date('2024-03-10T10:00:00');
    const next = nextCronTime('30 14 * * *', from);
    expect(next.getHours()).toBe(14);
    expect(next.getMinutes()).toBe(30);
  });

  it('computes interval schedules', () => {
    const from = new Date('2024-01-01T00:00:00Z');
    expect(computeNextRun({ type: 'interval', everyMs: 60_000 }, from).toISOString())
      .toBe('2024-01-01T00:01:00.000Z');
    expect(() => computeNextRun({ type: 'interval', everyMs: 10 }, from)).toThrow();
  });
});

describe('JobScheduler', () => {
  let store: string;
  let clock: number;

  beforeEach(() => { store = tmpStore(); clock = Date.parse('2024-01-01T00:00:00Z'); });
  afterEach(async () => { await fs.rm(store, { force: true }); });

  function makeScheduler(runner?: (job: ScheduledJob) => Promise<{ output: string }>) {
    return new JobScheduler({
      storePath: store,
      now: () => clock,
      runner: runner ?? (async (job) => ({ output: `ran ${job.name}` })),
    });
  }

  it('adds a job with a computed next run time', () => {
    const s = makeScheduler();
    const job = s.add({ name: 'daily', prompt: 'do it', schedule: { type: 'interval', everyMs: 60_000 } });
    expect(job.id).toMatch(/^job-/);
    expect(job.nextRunAt).toBe('2024-01-01T00:01:00.000Z');
    expect(s.list()).toHaveLength(1);
  });

  it('runs due jobs on tick and reschedules them', async () => {
    const s = makeScheduler();
    const job = s.add({ name: 'b', prompt: 'p', schedule: { type: 'interval', everyMs: 60_000 } });
    clock += 61_000;

    const results = await s.tick();
    expect(results).toHaveLength(1);
    expect(results[0].status).toBe('success');
    expect(results[0].output).toBe('ran b');

    const updated = s.get(job.id)!;
    expect(updated.runCount).toBe(1);
    expect(updated.lastStatus).toBe('success');
    expect(Date.parse(updated.nextRunAt!)).toBeGreaterThan(clock);
    // Not due again yet.
    expect(await s.tick()).toHaveLength(0);
  });

  it('records failures without crashing', async () => {
    const s = makeScheduler(async () => { throw new Error('network down'); });
    const job = s.add({ name: 'f', prompt: 'p', schedule: { type: 'interval', everyMs: 1000 } });
    const result = await s.runJob(job.id);
    expect(result?.status).toBe('error');
    expect(result?.error).toBe('network down');
    expect(s.get(job.id)!.lastError).toBe('network down');
  });

  it('disables a job once maxRuns is reached', async () => {
    const s = makeScheduler();
    const job = s.add({ name: 'limited', prompt: 'p', schedule: { type: 'interval', everyMs: 1000 }, maxRuns: 2 });
    await s.runJob(job.id);
    await s.runJob(job.id);
    const updated = s.get(job.id)!;
    expect(updated.enabled).toBe(false);
    expect(updated.nextRunAt).toBeUndefined();
    expect(updated.runCount).toBe(2);
  });

  it('skips disabled jobs', async () => {
    const s = makeScheduler();
    const job = s.add({ name: 'off', prompt: 'p', schedule: { type: 'interval', everyMs: 1000 }, enabled: false });
    clock += 10_000;
    expect(await s.tick()).toHaveLength(0);
    expect(s.get(job.id)!.runCount).toBe(0);
  });

  it('persists and reloads jobs', async () => {
    const s = makeScheduler();
    const job = s.add({ name: 'persisted', prompt: 'hello', schedule: { type: 'cron', expression: '0 9 * * 1' } });
    await s.save();

    const reloaded = makeScheduler();
    const count = await reloaded.load();
    expect(count).toBe(1);
    expect(reloaded.get(job.id)?.name).toBe('persisted');
    expect(reloaded.get(job.id)?.schedule).toEqual({ type: 'cron', expression: '0 9 * * 1' });
  });

  it('load returns 0 for a missing store', async () => {
    const s = new JobScheduler({ storePath: path.join(os.tmpdir(), 'does-not-exist-xyz.json'), runner: async () => ({ output: '' }) });
    expect(await s.load()).toBe(0);
  });
});
