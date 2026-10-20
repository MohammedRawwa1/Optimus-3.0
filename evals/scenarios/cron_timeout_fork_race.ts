import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { JobScheduler } from '../../packages/orchestrator/src/scheduler.js';
import type { EvalScenario } from '../harness.js';

/**
 * Failure mode: a scheduled job that times out orphans its process (fork race),
 * or the scheduler marks a failed run as success / loses the job's next run.
 */
export const cronTimeoutForkRace: EvalScenario = {
  id: 'cron_timeout_fork_race',
  subsystem: 'job scheduler',
  failureMode: 'A timed-out job reports success, loses its schedule, or invents state',
  async run(ctx) {
    const dir = mkdtempSync(join(tmpdir(), 'optimus-eval-cron-'));
    try {
      const scheduler = new JobScheduler({
        storePath: join(dir, 'jobs.json'),
        tickIntervalMs: 3_600_000,
        runner: async (job) => {
          if (job.name === 'flaky') throw new Error('job timed out after 2000ms');
          return { output: 'done' };
        },
      });

      const good = scheduler.add({ name: 'good', prompt: 'p', schedule: { type: 'interval', everyMs: 60_000 } });
      const bad = scheduler.add({ name: 'flaky', prompt: 'p', schedule: { type: 'interval', everyMs: 60_000 } });

      const okRun = await scheduler.runJob(good.id);
      ctx.equals('successful run records success', okRun?.status, 'success');

      const failRun = await scheduler.runJob(bad.id);
      ctx.equals('timed-out run records error', failRun?.status, 'error');
      ctx.check('error is preserved for diagnostics', (failRun?.error ?? '').includes('timed out'));

      const badJob = scheduler.get(bad.id)!;
      ctx.equals('a failed recurring job stays enabled', badJob.enabled, true);
      ctx.check('a failed job still reschedules', !!badJob.nextRunAt);
      ctx.equals('run count increments exactly once', badJob.runCount, 1);

      ctx.equals('an unknown job is never invented', await scheduler.runJob('does-not-exist'), undefined);

      const once = scheduler.add({
        name: 'once', prompt: 'p', schedule: { type: 'interval', everyMs: 60_000 }, maxRuns: 1,
      });
      await scheduler.runJob(once.id);
      ctx.equals('a job disables itself after maxRuns', scheduler.get(once.id)!.enabled, false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
};

export default cronTimeoutForkRace;
