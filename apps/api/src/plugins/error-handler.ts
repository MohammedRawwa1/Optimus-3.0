// =============================================================================
// MIMO 2.6 REST API — Global Error Handler Plugin
// =============================================================================

import type { FastifyInstance, FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import { MimoError, AuthenticationError, RateLimitError, ModelNotFoundError } from '@optimus/core';
import type { ApiResponse, ApiError } from '../types/api.js';

/**
 * Register global error handler for the Fastify server.
 * Maps known MIMO errors to appropriate HTTP status codes.
 */
export function registerErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler(
    (error: FastifyError | Error, _request: FastifyRequest, reply: FastifyReply) => {
      const requestId = (reply.request?.id as string) || 'unknown';
      const err = error as unknown as Record<string, unknown>;

      // Fastify validation errors (from schema validation)
      if ('validation' in error && error.validation) {
        const apiError: ApiError = {
          code: 'VALIDATION_ERROR',
          message: 'Request validation failed',
          details: { validation: error.validation },
        };
        const response: ApiResponse = {
          success: false,
          error: apiError,
          meta: { timestamp: new Date().toISOString(), requestId, version: '0.1.0' },
        };
        return reply.status(400).send(response);
      }

      // Fastify 404
      if (err.statusCode === 404) {
        const apiError: ApiError = {
          code: 'NOT_FOUND',
          message: error.message || 'Resource not found',
        };
        const response: ApiResponse = {
          success: false,
          error: apiError,
          meta: { timestamp: new Date().toISOString(), requestId, version: '0.1.0' },
        };
        return reply.status(404).send(response);
      }

      // Errors with explicit statusCode from preHandler hooks (e.g., auth)
      if (typeof err.statusCode === 'number' && err.statusCode >= 400) {
        const apiError: ApiError = {
          code: (err.code as string) || 'REQUEST_ERROR',
          message: error.message || 'Request failed',
        };
        const response: ApiResponse = {
          success: false,
          error: apiError,
          meta: { timestamp: new Date().toISOString(), requestId, version: '0.1.0' },
        };
        return reply.status(err.statusCode as number).send(response);
      }

      // MIMO rate limit errors
      if (error instanceof RateLimitError) {
        const apiError: ApiError = {
          code: 'RATE_LIMITED',
          message: error.message,
          details: error.details,
        };
        const response: ApiResponse = {
          success: false,
          error: apiError,
          meta: { timestamp: new Date().toISOString(), requestId, version: '0.1.0' },
        };
        return reply.status(429).send(response);
      }

      // MIMO auth errors
      if (error instanceof AuthenticationError) {
        const apiError: ApiError = {
          code: 'AUTHENTICATION_ERROR',
          message: error.message,
          details: error.details,
        };
        const response: ApiResponse = {
          success: false,
          error: apiError,
          meta: { timestamp: new Date().toISOString(), requestId, version: '0.1.0' },
        };
        return reply.status(401).send(response);
      }

      // MIMO model not found
      if (error instanceof ModelNotFoundError) {
        const apiError: ApiError = {
          code: 'MODEL_NOT_FOUND',
          message: error.message,
          details: error.details,
        };
        const response: ApiResponse = {
          success: false,
          error: apiError,
          meta: { timestamp: new Date().toISOString(), requestId, version: '0.1.0' },
        };
        return reply.status(404).send(response);
      }

      // MIMO generic error
      if (error instanceof MimoError) {
        const apiError: ApiError = {
          code: error.code || 'OPTIMUS_ERROR',
          message: error.message,
          details: error.details,
        };
        const response: ApiResponse = {
          success: false,
          error: apiError,
          meta: { timestamp: new Date().toISOString(), requestId, version: '0.1.0' },
        };
        const status = error.code === 'AGENT_ERROR' ? 404 : 400;
        return reply.status(status).send(response);
      }

      // Unknown / internal errors
      console.error('[API] Unhandled error:', error);
      const apiError: ApiError = {
        code: 'INTERNAL_ERROR',
        message: process.env.NODE_ENV === 'production'
          ? 'An internal error occurred'
          : error.message || 'Unknown error',
      };
      const response: ApiResponse = {
        success: false,
        error: apiError,
        meta: { timestamp: new Date().toISOString(), requestId, version: '0.1.0' },
      };
      return reply.status(500).send(response);
    }
  );
}
