// =============================================================================
// MIMO 2.6 REST API — Memory Routes (Vector Search)
// =============================================================================

import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { getApiContext } from '../lib/state.js';
import type { ApiResponse, MemoryQueryRequest, MemoryStoreRequest } from '../types/api.js';

export function registerMemoryRoutes(app: FastifyInstance): void {

  // GET /api/v1/memory/query — Query memory (vector search)
  app.get('/api/v1/memory/query', async (request: FastifyRequest<{ Querystring: { q?: string; k?: string; tenantId?: string } }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const queryText = request.query.q || '';
    const k = parseInt(request.query.k || '5', 10);

    // Search HNSW index via the intelligence pipeline
    const hnsw = ctx.pipeline.getHNSW();
    const stats = hnsw.getStats();

    let results: any[] = [];

    // If we have a query vector (can be passed as JSON body for POST),
    // otherwise just return index stats for the GET endpoint
    if (stats.size > 0) {
      // In production, we'd embed the query text here
      // For now, return recent entries info
      results = [{ info: `Index has ${stats.size} vectors across ${stats.levels} levels` }];
    }

    const response: ApiResponse = {
      success: true,
      data: {
        query: queryText,
        k,
        results,
        indexStats: stats,
      },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
    };
    return reply.send(response);
  });

  // POST /api/v1/memory/query — Query memory with vector
  app.post('/api/v1/memory/query', async (request: FastifyRequest<{ Body: MemoryQueryRequest }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const body = request.body;
    const k = body.k || 5;

    const hnsw = ctx.pipeline.getHNSW();

    if (!body.vector || body.vector.length === 0) {
      const response: ApiResponse = {
        success: false,
        error: { code: 'INVALID_VECTOR', message: 'Query vector is required' },
      };
      return reply.status(400).send(response);
    }

    const results = hnsw.search(body.vector, k);

    const response: ApiResponse = {
      success: true,
      data: { query: body.query, results, k },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
    };
    return reply.send(response);
  });

  // POST /api/v1/memory/store — Store in memory
  app.post('/api/v1/memory/store', async (request: FastifyRequest<{ Body: MemoryStoreRequest }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const body = request.body;

    if (!body.vector || body.vector.length === 0) {
      const response: ApiResponse = {
        success: false,
        error: { code: 'INVALID_VECTOR', message: 'Vector is required' },
      };
      return reply.status(400).send(response);
    }

    const hnsw = ctx.pipeline.getHNSW();
    hnsw.insert(body.id, body.vector, body.metadata);

    // Also run through intelligence pipeline for learning
    if (body.metadata) {
      await ctx.pipeline.run({
        task: body.metadata.task as string || body.id,
        agent: body.metadata.agent as string || 'api',
        outcome: (body.metadata.outcome as any) || 'success',
        embedding: body.vector,
        metadata: body.metadata,
      });
    }

    const response: ApiResponse = {
      success: true,
      data: { stored: true, id: body.id },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.1.0' },
    };
    return reply.status(201).send(response);
  });
}
