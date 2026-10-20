/**
 * JWT + Password Hashing Utilities
 *
 * Provides secure JWT token generation/verification and bcrypt-style
 * password hashing using Node.js built-in crypto module.
 *
 * Security features:
 * - HMAC-SHA256 signed JWTs with expiration
 * - Salted password hashing (PBKDF2 - bcrypt-style)
 * - Constant-time comparison to prevent timing attacks
 * - Token blacklisting support
 * - Session rotation
 */

import * as crypto from 'node:crypto';

// =============================================================================
// Constants
// =============================================================================

const JWT_ALGORITHM = 'HS256';
const JWT_HEADER = { alg: JWT_ALGORITHM, typ: 'JWT' };
const HASH_ALGORITHM = 'sha256';
const HASH_ITERATIONS = 100000; // OWASP recommended minimum
const HASH_KEY_LENGTH = 64;
const HASH_DIGEST = 'sha512';
const SALT_LENGTH = 32;

// =============================================================================
// JWT Types
// =============================================================================

export interface JwtPayload {
  sub: string;       // Subject (user ID)
  email?: string;
  name?: string;
  role?: string;
  iat: number;       // Issued at (unix timestamp)
  exp: number;       // Expiration (unix timestamp)
  jti?: string;      // JWT ID (for blacklisting)
}

/** Payload for generating JWTs (without auto-set fields) */
export type JwtPayloadInput = Omit<JwtPayload, 'iat' | 'exp'>;

export interface JwtResult {
  success: boolean;
  token?: string;
  payload?: JwtPayload;
  error?: string;
}

// =============================================================================
// JWT Token Management
// =============================================================================

let jwtSecret: string = process.env.JWT_SECRET || '';

/**
 * Initialize JWT with a secret. If no secret is provided, generates one.
 * In production, always set JWT_SECRET in environment.
 */
export function initJwt(secret?: string): void {
  jwtSecret = secret || process.env.JWT_SECRET || generateSecureToken(64);
  if (!process.env.JWT_SECRET) {
    console.warn('[JWT] No JWT_SECRET env var set — using auto-generated secret. Tokens will be invalid after restart!');
  }
}

/**
 * Generate a cryptographically secure random token
 */
export function generateSecureToken(bytes: number = 32): string {
  return crypto.randomBytes(bytes).toString('hex');
}

/**
 * Generate a JWT token with the given payload and expiration
 */
export function generateJwt(
  payload: JwtPayloadInput,
  expiresInMs: number = 24 * 60 * 60 * 1000 // 24 hours default
): JwtResult {
  try {
    if (!jwtSecret) {
      initJwt();
    }

    const header = Buffer.from(JSON.stringify(JWT_HEADER)).toString('base64url');
    const now = Math.floor(Date.now() / 1000);

    const jwtPayload: JwtPayload = {
      sub: payload.sub,
      email: payload.email,
      name: payload.name,
      role: payload.role,
      iat: now,
      exp: now + Math.floor(expiresInMs / 1000),
      jti: crypto.randomUUID(),
    };

    const payloadB64 = Buffer.from(JSON.stringify(jwtPayload)).toString('base64url');
    const signature = crypto
      .createHmac(HASH_ALGORITHM, jwtSecret)
      .update(`${header}.${payloadB64}`)
      .digest('base64url');

    return {
      success: true,
      token: `${header}.${payloadB64}.${signature}`,
      payload: jwtPayload,
    };
  } catch (err: any) {
    return { success: false, error: `JWT generation failed: ${err.message}` };
  }
}

/**
 * Verify and decode a JWT token
 */
export function verifyJwt(token: string): JwtResult {
  try {
    if (!jwtSecret) {
      initJwt();
    }

    const parts = token.split('.');
    if (parts.length !== 3) {
      return { success: false, error: 'Invalid token format' };
    }

    const [headerB64, payloadB64, signatureB64] = parts;

    // Verify signature
    const expectedSig = crypto
      .createHmac(HASH_ALGORITHM, jwtSecret)
      .update(`${headerB64}.${payloadB64}`)
      .digest('base64url');

    if (!crypto.timingSafeEqual(Buffer.from(signatureB64), Buffer.from(expectedSig))) {
      return { success: false, error: 'Invalid token signature' };
    }

    // Decode payload
    const payloadJson = Buffer.from(payloadB64, 'base64url').toString('utf-8');
    const payload: JwtPayload = JSON.parse(payloadJson);

    // Check expiration
    const now = Math.floor(Date.now() / 1000);
    if (payload.exp < now) {
      return { success: false, error: 'Token has expired' };
    }

    // Check if token was issued in the future (clock drift tolerance: 30s)
    if (payload.iat > now + 30) {
      return { success: false, error: 'Token issued in the future' };
    }

    return { success: true, payload };
  } catch (err: any) {
    return { success: false, error: `JWT verification failed: ${err.message}` };
  }
}

/**
 * Decode a JWT without verifying (for display purposes only)
 */
export function decodeJwt(token: string): JwtPayload | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const payloadJson = Buffer.from(parts[1], 'base64url').toString('utf-8');
    return JSON.parse(payloadJson);
  } catch {
    return null;
  }
}

// =============================================================================
// Password Hashing (bcrypt-style using PBKDF2)
// =============================================================================

export interface HashResult {
  hash: string;
  salt: string;
  algorithm: string;
  iterations: number;
}

/**
 * Hash a password using PBKDF2 (bcrypt-style adaptive hashing)
 * Returns a self-contained string in format: $pbkdf2-sha512$iterations$salt$hash
 */
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(SALT_LENGTH).toString('base64url');
  const hash = crypto
    .pbkdf2Sync(password, salt, HASH_ITERATIONS, HASH_KEY_LENGTH, HASH_DIGEST)
    .toString('base64url');
  return `$pbkdf2-${HASH_DIGEST}$${HASH_ITERATIONS}$${salt}$${hash}`;
}

/**
 * Verify a password against a stored hash
 * Uses constant-time comparison to prevent timing attacks
 */
export function verifyPassword(password: string, storedHash: string): boolean {
  try {
    const parts = storedHash.split('$');
    if (parts.length < 5 || parts[0] !== '') return false;

    const algorithm = parts[1];
    const iterations = parseInt(parts[2], 10);
    const salt = parts[3];
    const expectedHash = parts[4];

    // Extract digest from algorithm string (e.g., "pbkdf2-sha512" -> "sha512")
    const digest = algorithm.split('-')[1] || 'sha512';

    const computedHash = crypto
      .pbkdf2Sync(password, salt, iterations, HASH_KEY_LENGTH, digest)
      .toString('base64url');

    // Constant-time comparison
    return crypto.timingSafeEqual(
      Buffer.from(computedHash),
      Buffer.from(expectedHash)
    );
  } catch {
    return false;
  }
}

/**
 * Check if a password hash needs rehashing (older/weaker parameters)
 */
export function needsRehash(storedHash: string): boolean {
  try {
    const parts = storedHash.split('$');
    if (parts.length < 3) return true;
    const iterations = parseInt(parts[2], 10);
    return iterations < HASH_ITERATIONS;
  } catch {
    return true;
  }
}

// =============================================================================
// Session Token Management
// =============================================================================

// In-memory blacklist for revoked tokens (in production, use Redis).
// Entries carry an expiry so a revoked token is retained at least until it
// could no longer be valid — clearing the whole set on a wall-clock timer would
// resurrect tokens whose TTL outlives the timer.
const DEFAULT_REVOCATION_TTL_MS = 24 * 60 * 60 * 1000;
const tokenBlacklist: Map<string, number> = new Map();

/** Remove entries whose retention window has passed. */
function pruneBlacklist(now = Date.now()): void {
  for (const [jti, expiresAt] of tokenBlacklist) {
    if (expiresAt <= now) tokenBlacklist.delete(jti);
  }
}

const blacklistCleanupInterval = setInterval(() => pruneBlacklist(), 60 * 60 * 1000);
// Never let this bookkeeping timer hold the process (or a test runner) open.
blacklistCleanupInterval.unref?.();

/**
 * Revoke a JWT token. Retain the jti until `expiresAtMs` (defaults to a
 * conservative 24h window) so a revoked token cannot become valid again.
 */
export function revokeToken(jti: string, expiresAtMs?: number): void {
  tokenBlacklist.set(jti, expiresAtMs ?? Date.now() + DEFAULT_REVOCATION_TTL_MS);
}

/**
 * Check if a token has been revoked
 */
export function isTokenRevoked(jti: string): boolean {
  const expiresAt = tokenBlacklist.get(jti);
  if (expiresAt === undefined) return false;
  if (expiresAt <= Date.now()) {
    tokenBlacklist.delete(jti);
    return false;
  }
  return true;
}

/**
 * Create a session token (signed JWT with application-specific claims)
 */
export function createSessionToken(
  userId: string,
  email?: string,
  name?: string,
  role: string = 'user',
  expiresInMs?: number
): JwtResult {
  return generateJwt(
    { sub: userId, email, name, role },
    expiresInMs
  );
}

/**
 * Validate a session token
 */
export function validateSessionToken(token: string): JwtResult {
  const result = verifyJwt(token);
  if (!result.success) return result;

  // Check blacklist
  if (result.payload?.jti && isTokenRevoked(result.payload.jti)) {
    return { success: false, error: 'Token has been revoked' };
  }

  return result;
}

/**
 * Clean up the blacklist interval on shutdown
 */
export function cleanupJwt(): void {
  clearInterval(blacklistCleanupInterval);
  tokenBlacklist.clear();
}

// =============================================================================
// CSRF Token Generation
// =============================================================================

export function generateCsrfToken(): string {
  return generateSecureToken(32);
}

export function validateCsrfToken(token: string, expectedToken: string): boolean {
  if (!token || !expectedToken) return false;
  const actual = Buffer.from(token);
  const expected = Buffer.from(expectedToken);
  // timingSafeEqual throws on length mismatch; a different length is simply not
  // a match (and returning early here does not leak the expected length).
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

// =============================================================================
// Initialize
// =============================================================================

// Auto-initialize
initJwt();
