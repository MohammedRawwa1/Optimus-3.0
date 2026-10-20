import { describe, it, expect } from 'vitest';
import {
  generateJwt,
  verifyJwt,
  decodeJwt,
  createSessionToken,
  validateSessionToken,
  revokeToken,
  isTokenRevoked,
} from './jwt-utils.js';

describe('jwt-utils', () => {
  it('generates a signed token that verifies and decodes', () => {
    const result = generateJwt({ sub: 'user-1', email: 'a@b.c', role: 'admin' });
    expect(result.success).toBe(true);
    expect(result.token).toBeTruthy();

    const verified = verifyJwt(result.token!);
    expect(verified.success).toBe(true);
    expect(verified.payload?.sub).toBe('user-1');

    const decoded = decodeJwt(result.token!);
    expect(decoded?.email).toBe('a@b.c');
    expect(decoded?.jti).toBeTruthy();
  });

  it('rejects a tampered token', () => {
    const { token } = createSessionToken('user-2');
    const tampered = `${token!.slice(0, -2)}xx`;
    expect(verifyJwt(tampered).success).toBe(false);
  });

  it('keeps a revoked token revoked until its retention window passes', () => {
    const token = generateJwt({ sub: 'user-3' });
    const jti = token.payload!.jti!;

    revokeToken(jti, Date.now() + 60_000);
    expect(isTokenRevoked(jti)).toBe(true);
    expect(validateSessionToken(token.token!).success).toBe(false);
  });

  it('treats an already-expired revocation as not revoked', () => {
    revokeToken('stale-jti', Date.now() - 1);
    expect(isTokenRevoked('stale-jti')).toBe(false);
  });

  it('does not report an unrevoked token as revoked', () => {
    expect(isTokenRevoked('never-revoked')).toBe(false);
  });
});
