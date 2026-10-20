import { RedisRateLimitStore } from '../../packages/orchestrator/src/rate-limit-store.js';
import type { RedisDriver } from '../../packages/orchestrator/src/drivers/redis-driver.js';
import { CredentialPool } from '../../packages/orchestrator/src/credential-pool.js';
import { planConfinement } from '../../packages/orchestrator/src/sandbox-confinement.js';
import type { EvalScenario } from '../harness.js';

/**
 * Failure mode: when an auxiliary resource is exhausted (rate limit hit, all
 * keys cooling, no sandbox backend) the system proceeds as if healthy.
 */
export const auxiliaryResourceExhausted: EvalScenario = {
  id: 'auxiliary_resource_exhausted',
  subsystem: 'rate limit / credential pool / sandbox',
  failureMode: 'Exhausted auxiliary resource is treated as healthy instead of failing closed',
  async run(ctx) {
    // Rate limit exhausted: current exceeds max and a positive TTL is surfaced
    // (converted from the driver's seconds to the plugin's milliseconds).
    const driver = {
      checkRateLimit: async (_key: string, max: number) => ({ allowed: false, remaining: 0, ttl: 30, count: max + 1 }),
    } as unknown as RedisDriver;
    const store = new RedisRateLimitStore(driver, { defaultMax: 5, defaultWindowMs: 60_000 });
    const result = await new Promise<{ current: number; ttl: number }>((resolve, reject) => {
      store.incr('ip:1', (err, r) => (err || !r ? reject(err ?? new Error('no result')) : resolve(r)));
    });
    ctx.check('exhausted limit reports over the max', result.current > 5, `current=${result.current}`);
    ctx.equals('ttl converted to ms', result.ttl, 30_000);

    // Credentials exhausted: fail closed rather than selecting a cooling key.
    let now = 0;
    const pool = new CredentialPool({ failureThreshold: 1, cooldownMs: 60_000, now: () => now });
    pool.add({ id: 'only', provider: 'openai', apiKey: 'k' });
    pool.report('only', { ok: false });
    ctx.equals('no credential when all cooling', pool.acquire('openai'), undefined);
    now += 120_000;
    ctx.check('credential returns once cooled', pool.acquire('openai') !== undefined);

    // Sandbox exhausted: required confinement with no backend refuses to run.
    const plan = planConfinement('sh', ['-c', 'id'], { required: true }, {
      platform: 'linux',
      isAvailable: () => false,
    });
    ctx.equals('required sandbox refuses without a backend', plan.allowed, false);
  },
};

export default auxiliaryResourceExhausted;
