import {
  createSessionToken,
  validateSessionToken,
  revokeToken,
  decodeJwt,
  generateCsrfToken,
  validateCsrfToken,
  hashPassword,
  verifyPassword,
} from '../../packages/orchestrator/src/security/jwt-utils.js';
import type { EvalScenario } from '../harness.js';

/**
 * Failure mode: the dashboard session is not actually validated — CSRF or a
 * revoked token is accepted, or a token comparison leaks/throws on length.
 */
export const dashboardAuth: EvalScenario = {
  id: 'dashboard_auth',
  subsystem: 'session security',
  failureMode: 'Dashboard accepts a revoked token or a mismatched CSRF token',
  async run(ctx) {
    const t1 = createSessionToken('u1', 'a@x.dev', 'A', 'user', 60_000);
    const t2 = createSessionToken('u2', 'b@x.dev', 'B', 'user', 60_000);
    ctx.check('tokens are individually issued', !!t1.token && !!t2.token && t1.token !== t2.token);
    ctx.check('jtis differ per session', decodeJwt(t1.token!)?.jti !== decodeJwt(t2.token!)?.jti);
    ctx.equals('session validates', validateSessionToken(t1.token!).success, true);

    revokeToken(decodeJwt(t1.token!)!.jti as string);
    ctx.equals('revoked session is rejected', validateSessionToken(t1.token!).success, false);
    ctx.equals('other sessions survive revocation', validateSessionToken(t2.token!).success, true);

    // CSRF: matching passes, mismatched fails, and a length mismatch is a
    // false — never a thrown exception from the constant-time compare.
    const csrf = generateCsrfToken();
    ctx.equals('matching CSRF passes', validateCsrfToken(csrf, csrf), true);
    ctx.equals('different same-length CSRF fails', validateCsrfToken(csrf, 'f'.repeat(csrf.length)), false);
    let threw = false;
    try { validateCsrfToken(csrf, 'short'); } catch { threw = true; }
    ctx.equals('length-mismatched CSRF does not throw', threw, false);
    ctx.equals('length-mismatched CSRF is rejected', validateCsrfToken(csrf, 'short'), false);

    const hash = hashPassword('s3cret-pass');
    ctx.equals('password verifies', verifyPassword('s3cret-pass', hash), true);
    ctx.equals('wrong password rejected', verifyPassword('nope', hash), false);
  },
};

export default dashboardAuth;
