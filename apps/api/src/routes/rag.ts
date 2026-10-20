// =============================================================================
// MIMO 2.7 REST API — RAG (Retrieval-Augmented Generation) Routes
// =============================================================================
//
//   POST   /api/v1/rag/ingest              — index a text document
//   POST   /api/v1/rag/search              — hybrid (vector + BM25) search, with trace
//   POST   /api/v1/rag/context             — build an LLM-ready context block
//   GET    /api/v1/rag/retrieval-stats     — latency percentiles + cache hit rates
//   GET    /api/v1/rag/documents           — list indexed documents
//   GET    /api/v1/rag/documents/:id       — get a document + its chunks
//   DELETE /api/v1/rag/documents/:id       — remove a document
//   GET    /api/v1/rag/health              — embedding backend status
// =============================================================================

import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { getApiContext } from '../lib/state.js';
import type { ApiResponse } from '../types/api.js';

export function registerRagRoutes(app: FastifyInstance): void {

  // ── POST /api/v1/rag/ingest ─────────────────────────────────────────────
  app.post('/api/v1/rag/ingest', {
    schema: {
      tags: ['RAG'],
      summary: 'Index a text document into the knowledge base',
      body: {
        type: 'object',
        required: ['text', 'source'],
        properties: {
          text: { type: 'string', description: 'Full document text' },
          source: { type: 'string', description: 'Source path, URL, or identifier' },
          title: { type: 'string' },
          mime: { type: 'string' },
          metadata: { type: 'object' },
        },
      },
    },
  }, async (request: FastifyRequest<{ Body: { text: string; source: string; title?: string; mime?: string; metadata?: Record<string, unknown> } }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const { text, source, title, mime, metadata } = request.body || {};
    if (!text || !source) {
      return reply.status(400).send({
        success: false,
        error: { code: 'INVALID_INPUT', message: 'Both "text" and "source" are required' },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.2.0' },
      } as ApiResponse);
    }

    const result = await ctx.rag.ingest({ text, source, title, mime, metadata });
    await ctx.rag.maybeSave();

    return reply.status(201).send({
      success: true,
      data: result,
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.2.0' },
    } as ApiResponse);
  });

  // ── POST /api/v1/rag/search ─────────────────────────────────────────────
  app.post('/api/v1/rag/search', {
    schema: {
      tags: ['RAG'],
      summary: 'Vector-search the knowledge base',
      body: {
        type: 'object',
        required: ['query'],
        properties: {
          query: { type: 'string' },
          k: { type: 'number', description: 'Number of passages (default 5)' },
          minScore: { type: 'number', description: 'Similarity threshold (default 0.2)' },
        },
      },
    },
  }, async (request: FastifyRequest<{ Body: { query: string; k?: number; minScore?: number; deadlineMs?: number; useLexical?: boolean; useRerank?: boolean } }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const { query, k, minScore, deadlineMs, useLexical, useRerank } = request.body || {};
    if (!query) {
      return reply.status(400).send({
        success: false,
        error: { code: 'INVALID_INPUT', message: '"query" is required' },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.2.0' },
      } as ApiResponse);
    }

    // Always carry the trace: it is what makes retrieval latency observable
    // (per-stage timings, which lanes answered, cache hit/miss, budget cuts).
    const { results, trace } = await ctx.rag.searchWithTrace(query, k ?? 5, minScore, {
      deadlineMs,
      useLexical,
      useRerank,
    });
    return reply.send({
      success: true,
      data: { query, count: results.length, results, trace },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.2.0' },
    } as ApiResponse);
  });

  // ── GET /api/v1/rag/retrieval-stats ─────────────────────────────────────
  app.get('/api/v1/rag/retrieval-stats', {
    schema: {
      tags: ['RAG'],
      summary: 'Retrieval latency percentiles, cache hit rates, lane health',
    },
  }, async (request, reply) => {
    const ctx = getApiContext();
    return reply.send({
      success: true,
      // `lanes` covers the extra embedding spaces contributing to fusion; null
      // when none are registered, which is the default single-provider setup.
      data: { ...ctx.rag.getRetrievalStats(), lanes: ctx.rag.getLaneStats() },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.2.0' },
    } as ApiResponse);
  });

  // ── POST /api/v1/rag/context ────────────────────────────────────────────
  app.post('/api/v1/rag/context', {
    schema: { tags: ['RAG'], summary: 'Build an LLM-ready context block from retrieval' },
  }, async (request: FastifyRequest<{ Body: { query: string; k?: number; maxChars?: number } }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const { query, k, maxChars } = request.body || {};
    if (!query) {
      return reply.status(400).send({
        success: false,
        error: { code: 'INVALID_INPUT', message: '"query" is required' },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.2.0' },
      } as ApiResponse);
    }
    const built = await ctx.rag.buildContext(query, k ?? 5, maxChars ?? 4000);
    return reply.send({
      success: true,
      data: built,
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.2.0' },
    } as ApiResponse);
  });

  // ── GET /api/v1/rag/documents ───────────────────────────────────────────
  app.get('/api/v1/rag/documents', {
    schema: { tags: ['RAG'], summary: 'List indexed documents' },
  }, async (request, reply) => {
    const ctx = getApiContext();
    return reply.send({
      success: true,
      data: { documents: ctx.rag.listDocuments(), stats: ctx.rag.getStats() },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.2.0' },
    } as ApiResponse);
  });

  // ── GET /api/v1/rag/documents/:id ───────────────────────────────────────
  app.get('/api/v1/rag/documents/:id', {
    schema: { tags: ['RAG'], summary: 'Get a document and its chunks' },
  }, async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const doc = ctx.rag.getDocument(request.params.id);
    if (!doc) {
      return reply.status(404).send({
        success: false,
        error: { code: 'DOCUMENT_NOT_FOUND', message: `Document not found: ${request.params.id}` },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.2.0' },
      } as ApiResponse);
    }
    return reply.send({
      success: true,
      data: { document: doc, chunks: ctx.rag.getChunks(request.params.id) },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.2.0' },
    } as ApiResponse);
  });

  // ── DELETE /api/v1/rag/documents/:id ────────────────────────────────────
  app.delete('/api/v1/rag/documents/:id', {
    schema: { tags: ['RAG'], summary: 'Remove a document from the knowledge base' },
  }, async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const deleted = ctx.rag.deleteDocument(request.params.id);
    await ctx.rag.maybeSave();
    return reply.status(deleted ? 200 : 404).send({
      success: deleted,
      data: { deleted, id: request.params.id },
      error: deleted ? undefined : { code: 'DOCUMENT_NOT_FOUND', message: `Document not found: ${request.params.id}` },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.2.0' },
    } as ApiResponse);
  });

  // ── GET /api/v1/rag/health ──────────────────────────────────────────────
  app.get('/api/v1/rag/health', {
    schema: { tags: ['RAG'], summary: 'Embedding backend status and knowledge-base stats' },
  }, async (request, reply) => {
    const ctx = getApiContext();
    const health = await ctx.embeddings.healthCheck().catch((err) => ({ ok: false, message: String(err) }));
    return reply.send({
      success: true,
      data: { embedding: { ...health, provider: ctx.embeddings.id, model: ctx.embeddings.model }, stats: ctx.rag.getStats() },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.2.0' },
    } as ApiResponse);
  });
}
