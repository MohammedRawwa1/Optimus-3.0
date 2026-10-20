// =============================================================================
// MIMO 2.6 REST API — Attachment Routes (Phase 5.1)
// =============================================================================
//
// Endpoints:
//   POST /api/v1/attachments/download       — Download & scan a single attachment URL
//   POST /api/v1/attachments/download-batch  — Download multiple attachment URLs
//   GET  /api/v1/attachments/stats           — Get attachment handler statistics
//
// Security features:
//   - SSRF protection (private IP blocking, DNS-level resolution)
//   - Domain allowlist/blocklist enforcement
//   - Size limits per attachment type
//   - Optional Doc-Guard deep security scanning
//   - MIME verification (extension vs content-type)
// =============================================================================

import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { getApiContext } from '../lib/state.js';
import type { ApiResponse, DownloadAttachmentRequest, DownloadBatchRequest, AttachmentDownloadResponse, AttachmentStatsResponse } from '../types/api.js';

// =============================================================================
// Routes
// =============================================================================

export function registerAttachmentRoutes(app: FastifyInstance): void {

  // ── POST /api/v1/attachments/download ───────────────────────────────────
  // Download a single attachment from a URL with optional Doc-Guard scanning.

  app.post('/api/v1/attachments/download', {
    schema: {
      tags: ['Attachments'],
      summary: 'Download and security-scan an attachment from a URL',
      description: 'Downloads a file from the given URL with SSRF protection, size limits, MIME verification, and Doc-Guard security scanning. Returns parsed content for text-based types (JSON, CSV, text, HTML, markdown).',
      body: {
        type: 'object',
        required: ['url'],
        properties: {
          url: { type: 'string', format: 'uri', description: 'URL to download the attachment from' },
        },
      },
    },
  }, async (request: FastifyRequest<{ Body: DownloadAttachmentRequest }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const { url } = request.body;

    if (!url || typeof url !== 'string') {
      return reply.status(400).send({
        success: false,
        error: { code: 'INVALID_URL', message: 'A valid URL is required' },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
      } as ApiResponse);
    }

    // Doc-Guard is always configured on the singleton handler in state.ts
    const result = await ctx.attachmentHandler.download(url);

    if (!result.success) {
      return reply.status(400).send({
        success: false,
        error: { code: 'DOWNLOAD_FAILED', message: result.error.message },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
      } as ApiResponse);
    }

    const attachment = result.value;

    const response: ApiResponse<AttachmentDownloadResponse> = {
      success: true,
      data: {
        metadata: attachment.metadata,
        textContent: attachment.textContent,
        parsedJson: attachment.parsedJson,
        csvRows: attachment.csvRows,
        parsed: attachment.parsed,
      },
      meta: {
        timestamp: new Date().toISOString(),
        requestId: request.id as string,
        version: '0.1.0',
        type: attachment.metadata.type,
        size: attachment.metadata.size,
        downloadTimeMs: attachment.metadata.downloadTimeMs,
      },
    };

    return reply.send(response);
  });

  // ── POST /api/v1/attachments/download-batch ─────────────────────────────
  // Download multiple attachments in parallel (with concurrency limit).

  app.post('/api/v1/attachments/download-batch', {
    schema: {
      tags: ['Attachments'],
      summary: 'Download multiple attachments in parallel',
      description: 'Downloads multiple attachment URLs simultaneously with concurrency limits, SSRF protection, and Doc-Guard security scanning.',
      body: {
        type: 'object',
        required: ['urls'],
        properties: {
          urls: { type: 'array', items: { type: 'string', format: 'uri' }, description: 'Array of attachment URLs to download' },
        },
      },
    },
  }, async (request: FastifyRequest<{ Body: DownloadBatchRequest }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const { urls } = request.body;

    if (!urls || !Array.isArray(urls) || urls.length === 0) {
      return reply.status(400).send({
        success: false,
        error: { code: 'INVALID_URLS', message: 'At least one URL is required' },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
      } as ApiResponse);
    }

    if (urls.length > 50) {
      return reply.status(400).send({
        success: false,
        error: { code: 'TOO_MANY_URLS', message: 'Maximum 50 URLs per batch request' },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
      } as ApiResponse);
    }

    // Doc-Guard is always configured on the singleton handler in state.ts
    const results = await ctx.attachmentHandler.downloadAll(urls);

    const response: ApiResponse<{
      results: Array<{
        url: string;
        success: boolean;
        error?: string;
        metadata?: AttachmentDownloadResponse['metadata'];
        textContent?: string;
        parsed?: Record<string, unknown>;
      }>;
      totalSuccess: number;
      totalFailed: number;
    }> = {
      success: true,
      data: {
        results: results.map((r, i) => {
          if (r.success) {
            const attachment = r.value;
            return {
              url: urls[i],
              success: true,
              metadata: attachment.metadata,
              textContent: attachment.textContent,
              parsed: attachment.parsed,
            };
          }
          return {
            url: urls[i],
            success: false,
            error: r.error.message,
          };
        }),
        totalSuccess: results.filter(r => r.success).length,
        totalFailed: results.filter(r => !r.success).length,
      },
      meta: {
        timestamp: new Date().toISOString(),
        requestId: request.id as string,
        version: '0.1.0',
        total: urls.length,
      },
    };

    return reply.send(response);
  });

  // ── GET /api/v1/attachments/stats ───────────────────────────────────────
  // Get attachment handler statistics.

  app.get('/api/v1/attachments/stats', {
    schema: {
      tags: ['Attachments'],
      summary: 'Get attachment handler statistics',
      description: 'Returns download statistics including total downloads, bytes transferred, cache hits, blocked requests, and threat detection counts.',
    },
  }, async (request, reply) => {
    const ctx = getApiContext();
    const stats = ctx.attachmentHandler.getStats();

    const response: ApiResponse<AttachmentStatsResponse> = {
      success: true,
      data: stats,
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
    };

    return reply.send(response);
  });
}
