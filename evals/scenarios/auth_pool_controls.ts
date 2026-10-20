import { CredentialPool } from '../../packages/orchestrator/src/credential-pool.js';
import {
  createSessionToken,
  validateSessionToken,
  revokeToken,
  decodeJwt,
  hashPassword,
  verifyPassword,
} from '../../packages/orchestrator/src/security/jwt-utils.js';
import type { EvalScenario } from '../harness.js';

/**
 * Failure mode: a dead or rate-limited API key keeps being selected, and a
 * revoked session token keeps working — authentication that degrades silently.
 */
export const authPoolControls: EvalScenario = {
  id: 'auth_pool_controls',
  subsystem: 'credential-pool + jwt',
  failureMode: 'Exhausted credentials are reused and revoked tokens still authenticate',
  async run(ctx) {
    let now = 1_000_000;
    const pool = new CredentialPool({ failureThreshold: 2, cooldownMs: 60_000, now: () => now });
    pool.add({ id: 'a', provider: 'openai', apiKey: 'ka' });
    pool.add({ id: 'b', provider: 'openai', apiKey: 'kb' });

    const first = pool.acquire('openai');
    const second = pool.acquire('openai');
    ctx.check('keys rotate round-robin', first?.id === 'a' && second?.id === 'b', `${first?.id}/${second?.id}`);

    // Fail key `a` to its threshold; only `b` should be served.
    pool.report('a', { ok: false });
    pool.report('a', { ok: false });
    const next = pool.acquire('openai');
    ctx.equals('a cooling key is benched', next?.id, 'b');
    ctx.equals('pool reports one cooling key', pool.providerStatus('openai').cooling, 1);

    // Every key cooling ⇒ acquire fails closed, never guesses.
    pool.report('b', { ok: false });
    pool.report('b', { ok: false });
    ctx.equals('all keys exhausted ⇒ no credential', pool.acquire('openai'), undefined);

    // Cooldown expires and keys recover.
    now += 120_000;
    ctx.check('keys recover after cooldown', pool.acquire('openai') !== undefined);

    // Session token lifecycle.
    const issued = createSessionToken('user-1', 'u@example.com', 'U', 'user', 60_000);
    ctx.check('token issued', issued.success && !!issued.token);
    ctx.equals('fresh token validates', validateSessionToken(issued.token!).success, true);

    const jti = decodeJwt(issued.token!)?.jti as string;
    revokeToken(jti);
    ctx.equals('revoked token is rejected', validateSessionToken(issued.token!).success, false);

    // Password verification is exact.
    const hash = hashPassword('correct horse');
    ctx.equals('correct password verifies', verifyPassword('correct horse', hash), true);
    ctx.equals('wrong password fails', verifyPassword('wrong horse', hash), false);
  },
};

export default authPoolControls;
