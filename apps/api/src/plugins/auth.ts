// =============================================================================
// MIMO 2.6 REST API — Authentication Plugin
// =============================================================================

import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { getApiContext } from '../lib/state.js';

// =============================================================================
// Auth Configuration
// =============================================================================

export interface AuthConfig {
  /** Master API key for admin access (bypasses tenant auth) */
  masterApiKey?: string;
  /** Whether to require auth on all endpoints */
  requireAuth: boolean;
  /** Routes that don't require auth */
  publicRoutes: string[];
}

const DEFAULT_AUTH_CONFIG: AuthConfig = {
  requireAuth: false, // Off by default for development
  publicRoutes: [
    '/api/v1/health',
    '/api/v1/docs',
    '/openapi.json',
  ],
};

let authConfig: AuthConfig = { ...DEFAULT_AUTH_CONFIG };

/**
 * Configure authentication settings
 */
export function configureAuth(config: Partial<AuthConfig>): void {
  authConfig = { ...authConfig, ...config };
}

// =============================================================================
// Tenant Auth Decorator
// =============================================================================

declare module 'fastify' {
  interface FastifyRequest {
    tenantId?: string;
    isAdmin?: boolean;
  }
}

// =============================================================================
// Auth Hook
// =============================================================================

/**
 * PreHandler hook that validates authentication and extracts tenant context.
 * Checks:
 * 1. x-api-key header against master key (admin access)
 * 2. x-api-key header against registered tenant API keys
 * 3. x-tenant-id header for direct tenant specification
 */
export async function authHook(
  request: FastifyRequest,
  _reply: FastifyReply
): Promise<void> {
  // Skip auth for public routes
  const url = request.url.split('?')[0];
  if (authConfig.publicRoutes.some((route) => url.startsWith(route))) {
    return;
  }

  if (!authConfig.requireAuth) {
    // Dev mode: extract tenant header if provided
    const tenantHeader = request.headers['x-tenant-id'] as string | undefined;
    if (tenantHeader) {
      request.tenantId = tenantHeader;
    }
    return;
  }

  const apiKey = request.headers['x-api-key'] as string | undefined;

  // Check master key
  if (authConfig.masterApiKey && apiKey === authConfig.masterApiKey) {
    request.isAdmin = true;
    return;
  }

  // Validate against tenant API keys
  if (apiKey) {
    const ctx = getApiContext();
    const tenant = ctx.tenants.validateApiKey(apiKey);
    if (tenant) {
      request.tenantId = tenant.id;
      return;
    }
  }

  // No valid auth found
  const error = new Error('Authentication required');
  (error as any).statusCode = 401;
  (error as any).code = 'AUTH_REQUIRED';
  throw error;
}

/**
 * Register auth plugin on the Fastify instance
 */
export function registerAuthPlugin(app: FastifyInstance): void {
  app.addHook('preHandler', authHook);
}
