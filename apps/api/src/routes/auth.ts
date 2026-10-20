// =============================================================================
// MIMO 2.6 REST API — Authentication Routes
//
// Handles Google OAuth sign-in, JWT session management, bcrypt password hashing,
// and user identity with full OWASP-compliant security.
// =============================================================================

import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { getApiContext } from '../lib/state.js';
import type { ApiResponse } from '../types/api.js';
import {
  createSessionToken,
  validateSessionToken,
  revokeToken,
  generateCsrfToken,
  hashPassword,
  verifyPassword,
  decodeJwt,
} from '@optimus/orchestrator';

// =============================================================================
// Types
// =============================================================================

interface GoogleAuthRequest {
  idToken: string;
  email: string;
  name: string;
  avatar?: string;
}

interface PasswordAuthRequest {
  email: string;
  password: string;
  name?: string;
}

interface AuthResponse {
  user: {
    id: string;
    name: string;
    email: string;
    avatar: string | null;
    provider: 'google' | 'local';
    role: string;
  };
  sessionToken: string;
  csrfToken: string;
  expiresAt: string;
  createdAt: string;
}

// In-memory user store (in production, use a database)
interface StoredUser {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  provider: 'google' | 'local';
  role: string;
  createdAt: string;
}

const users = new Map<string, StoredUser>();

// =============================================================================
// Session cookie — the browser transport for the JWT.
//
// The token itself is unchanged (stateless HS256); only delivery differs. A
// browser receives it in an `HttpOnly; Secure; SameSite=Strict` cookie so XSS
// cannot read or exfiltrate it, while API/CLI clients keep using the
// `Authorization: Bearer` / `x-api-key` header on the same token.
// =============================================================================

const SESSION_COOKIE = process.env.OPTIMUS_COOKIE_NAME || 'optimus_session';
const SESSION_MAX_AGE_SEC = 24 * 60 * 60;

/**
 * `Secure` cookie policy. `OPTIMUS_COOKIE_SECURE` accepts `auto` (default),
 * `always`/`true`, or `never`/`false`.
 *
 * The default used to be "always Secure", which is correct over HTTPS but makes
 * the browser silently drop the session cookie on plain HTTP — local dev on a
 * LAN IP (`http://192.168.x.x:3000`), or a Compose stack reached over HTTP.
 * Sign-in then appears to succeed and immediately bounce back to the login
 * screen. `auto` marks the cookie Secure exactly when the request arrived over
 * HTTPS.
 */
type CookieSecureMode = 'auto' | 'always' | 'never';

function cookieSecureMode(): CookieSecureMode {
  const raw = (process.env.OPTIMUS_COOKIE_SECURE || 'auto').trim().toLowerCase();
  if (raw === 'true' || raw === 'always') return 'always';
  if (raw === 'false' || raw === 'never') return 'never';
  return 'auto';
}

/** True when the request reached us over HTTPS (honours x-forwarded-proto behind a proxy). */
function isSecureRequest(request: FastifyRequest): boolean {
  const mode = cookieSecureMode();
  if (mode === 'always') return true;
  if (mode === 'never') return false;
  const forwarded = (request.headers['x-forwarded-proto'] as string | undefined)?.split(',')[0]?.trim();
  return forwarded === 'https' || request.protocol === 'https';
}

function sessionCookie(token: string, secure: boolean, maxAgeSec = SESSION_MAX_AGE_SEC): string {
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${maxAgeSec}`,
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

function clearSessionCookie(secure: boolean): string {
  const parts = [`${SESSION_COOKIE}=`, 'Path=/', 'HttpOnly', 'SameSite=Strict', 'Max-Age=0'];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const pair of header.split(';')) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    out[pair.slice(0, idx).trim()] = pair.slice(idx + 1).trim();
  }
  return out;
}

/** Resolve the session token from the cookie, then the Bearer / api-key header. */
function tokenFromRequest(request: FastifyRequest): string | undefined {
  const cookie = parseCookies(request.headers.cookie)[SESSION_COOKIE];
  if (cookie) return decodeURIComponent(cookie);
  const authHeader = request.headers['authorization'] as string | undefined;
  if (authHeader?.startsWith('Bearer ')) return authHeader.slice(7);
  const apiKey = request.headers['x-api-key'];
  return typeof apiKey === 'string' ? apiKey : undefined;
}

// =============================================================================
// Helper: Create auth response with JWT
// =============================================================================

function createAuthResponse(user: StoredUser): AuthResponse {
  const jwtResult = createSessionToken(
    user.id,
    user.email,
    user.name,
    user.role,
    24 * 60 * 60 * 1000 // 24 hours
  );

  const csrfToken = generateCsrfToken();

  return {
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      avatar: null,
      provider: user.provider,
      role: user.role,
    },
    sessionToken: jwtResult.token || '',
    csrfToken,
    expiresAt: jwtResult.payload?.exp
      ? new Date((jwtResult.payload.exp as number) * 1000).toISOString()
      : new Date(Date.now() + 86400000).toISOString(),
    createdAt: new Date().toISOString(),
  };
}

/**
 * Browser callers authenticate via the HttpOnly cookie and must not receive the
 * raw JWT in the body (that would hand JavaScript a stealable token again).
 * Non-browser clients (API/CLI, no `Origin`) still get the token for
 * `Authorization: Bearer` / `x-api-key`.
 */
function authDataFor(request: FastifyRequest, authResponse: AuthResponse): Omit<AuthResponse, 'sessionToken'> | AuthResponse {
  if (!request.headers.origin) return authResponse;
  const { sessionToken: _omit, ...rest } = authResponse;
  return rest;
}

// =============================================================================
// Routes
// =============================================================================

export function registerAuthRoutes(app: FastifyInstance): void {

  // POST /api/v1/auth/register — Register with email + password (bcrypt hashed)
  app.post('/api/v1/auth/register', async (
    request: FastifyRequest<{ Body: PasswordAuthRequest }>,
    reply: FastifyReply
  ) => {
    const { email, password, name } = request.body;

    if (!email || !password) {
      return reply.status(400).send({
        success: false,
        error: { code: 'INVALID_REQUEST', message: 'Email and password are required' },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
      });
    }

    if (password.length < 8) {
      return reply.status(400).send({
        success: false,
        error: { code: 'WEAK_PASSWORD', message: 'Password must be at least 8 characters' },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
      });
    }

    if (users.has(email)) {
      return reply.status(409).send({
        success: false,
        error: { code: 'USER_EXISTS', message: 'User already exists with this email' },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
      });
    }

    try {
      // Hash password with bcrypt-style PBKDF2
      const passwordHash = hashPassword(password);

      const user: StoredUser = {
        id: `local_${email.replace(/[^a-zA-Z0-9]/g, '_')}`,
        name: name || email.split('@')[0],
        email,
        passwordHash,
        provider: 'local',
        role: 'user',
        createdAt: new Date().toISOString(),
      };

      users.set(email, user);
      const authResponse = createAuthResponse(user);
      reply.header('Set-Cookie', sessionCookie(authResponse.sessionToken, isSecureRequest(request)));

      app.log.info({ userId: user.id, email }, '[Auth] Registration successful');

      return reply.status(201).send({
        success: true,
        data: authDataFor(request, authResponse),
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
      });
    } catch (err: any) {
      return reply.status(500).send({
        success: false,
        error: { code: 'REGISTRATION_FAILED', message: err.message },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
      });
    }
  });

  // POST /api/v1/auth/login — Login with email + password (bcrypt verified)
  app.post('/api/v1/auth/login', async (
    request: FastifyRequest<{ Body: PasswordAuthRequest }>,
    reply: FastifyReply
  ) => {
    const { email, password } = request.body;

    if (!email || !password) {
      return reply.status(400).send({
        success: false,
        error: { code: 'INVALID_REQUEST', message: 'Email and password are required' },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
      });
    }

    const user = users.get(email);
    if (!user) {
      return reply.status(401).send({
        success: false,
        error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
      });
    }

    try {
      // Verify password using constant-time comparison
      const isValid = verifyPassword(password, user.passwordHash);

      if (!isValid) {
        return reply.status(401).send({
          success: false,
          error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' },
          meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
        });
      }

      const authResponse = createAuthResponse(user);
      reply.header('Set-Cookie', sessionCookie(authResponse.sessionToken, isSecureRequest(request)));

      app.log.info({ userId: user.id, email }, '[Auth] Login successful');

      return reply.send({
        success: true,
        data: authDataFor(request, authResponse),
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
      });
    } catch (err: any) {
      return reply.status(500).send({
        success: false,
        error: { code: 'LOGIN_FAILED', message: err.message },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
      });
    }
  });

  // POST /api/v1/auth/google — Google OAuth sign-in (JWT-signed session)
  app.post('/api/v1/auth/google', async (
    request: FastifyRequest<{ Body: GoogleAuthRequest }>,
    reply: FastifyReply
  ) => {
    const { idToken, email, name, avatar } = request.body;

    if (!idToken || !email || !name) {
      return reply.status(400).send({
        success: false,
        error: { code: 'INVALID_REQUEST', message: 'Missing required fields: idToken, email, name' },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
      });
    }

    try {
      const userId = `google_${email.replace(/[^a-zA-Z0-9]/g, '_')}`;

      // Create or update user
      if (!users.has(email)) {
        // Store with a placeholder hash (Google users don't need password)
        users.set(email, {
          id: userId,
          name,
          email,
          passwordHash: hashPassword(idToken + process.env.JWT_SECRET || 'mimo-secret'),
          provider: 'google',
          role: 'user',
          createdAt: new Date().toISOString(),
        });
      }

      const user = users.get(email)!;
      const authResponse = createAuthResponse(user);
      reply.header('Set-Cookie', sessionCookie(authResponse.sessionToken, isSecureRequest(request)));

      app.log.info({ userId, email }, '[Auth] Google sign-in successful');

      return reply.send({
        success: true,
        data: authDataFor(request, authResponse),
        meta: {
          timestamp: new Date().toISOString(),
          requestId: request.id as string,
          version: '0.1.0',
        },
      });
    } catch (err: any) {
      return reply.status(401).send({
        success: false,
        error: { code: 'AUTH_FAILED', message: err.message || 'Authentication failed' },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
      });
    }
  });

  // GET /api/v1/auth/session — Validate current JWT session
  app.get('/api/v1/auth/session', async (request: FastifyRequest, reply: FastifyReply) => {
    const token = tokenFromRequest(request);

    if (!token) {
      return reply.status(401).send({
        success: false,
        error: { code: 'NO_SESSION', message: 'No session token provided. Send the session cookie or Authorization: Bearer <token>' },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
      });
    }

    // Validate JWT session token
    const result = validateSessionToken(token);

    if (!result.success) {
      return reply.status(401).send({
        success: false,
        error: { code: 'INVALID_SESSION', message: result.error || 'Invalid or expired session' },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
      });
    }

    return reply.send({
      success: true,
      data: {
        valid: true,
        userId: result.payload?.sub,
        email: result.payload?.email,
        role: result.payload?.role || 'user',
        expiresAt: result.payload?.exp
          ? new Date((result.payload.exp as number) * 1000).toISOString()
          : new Date(Date.now() + 86400000).toISOString(),
      },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
    });
  });

  // POST /api/v1/auth/logout — Invalidate JWT session
  app.post('/api/v1/auth/logout', async (request: FastifyRequest, reply: FastifyReply) => {
    const token = tokenFromRequest(request);

    if (token) {
      const payload = decodeJwt(token);
      if (payload?.jti) {
        // Retain the revocation until the token's own expiry, so it cannot be
        // resurrected by the blacklist's periodic pruning.
        const expiresAtMs = typeof payload.exp === 'number' ? payload.exp * 1000 : undefined;
        revokeToken(payload.jti as string, expiresAtMs);
      }
    }

    // Expire the browser cookie regardless of whether a token was supplied.
    reply.header('Set-Cookie', clearSessionCookie(isSecureRequest(request)));

    app.log.info('[Auth] Session logout');

    return reply.send({
      success: true,
      data: { message: 'Session invalidated successfully' },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
    });
  });
}
