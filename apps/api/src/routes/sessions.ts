// =============================================================================
// Optimus 3.0 REST API — Session Log
// =============================================================================
//
//   GET    /api/v1/sessions                 — list sessions (summaries + stats)
//   GET    /api/v1/sessions/search          — full-text search across events
//   POST   /api/v1/sessions/:id/events      — append an event to a session
//   GET    /api/v1/sessions/:id             — projection + recent events
//   GET    /api/v1/sessions/:id/events      — events only
//   PATCH  /api/v1/sessions/:id/title       — set a session title
//   DELETE /api/v1/sessions/:id             — delete a session
// =============================================================================

import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { getApiContext } from '../lib/state.js';
import type { ApiResponse } from '../types/api.js';

interface EventBody {
  type?: string;
  data?: Record<string, unknown>;
  text?: string;
}

interface TitleBody {
  title?: string;
}

function meta(request: FastifyRequest) {
  return { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' };
}

function fail(request: FastifyRequest, code: string, message: string): ApiResponse {
  return { success: false, error: { code, message }, meta: meta(request) };
}

export function registerSessionRoutes(app: FastifyInstance): void {

  app.get('/api/v1/sessions', {
    schema: { tags: ['Sessions'], summary: 'List session summaries with log stats' },
  }, async (request, reply) => {
    const ctx = getApiContext();
    const sessions = await ctx.sessionLog.listSessions();
    return reply.send({
      success: true,
      data: { sessions, total: sessions.length, stats: ctx.sessionLog.stats() },
      meta: meta(request),
    } as ApiResponse);
  });

  app.get('/api/v1/sessions/search', {
    schema: {
      tags: ['Sessions'],
      summary: 'Full-text search over session events',
      querystring: {
        type: 'object',
        required: ['q'],
        properties: {
          q: { type: 'string' },
          limit: { type: 'number' },
          sessionId: { type: 'string' },
        },
      },
    },
  }, async (request: FastifyRequest<{ Querystring: { q: string; limit?: number; sessionId?: string } }>, reply) => {
    const ctx = getApiContext();
    const { q, limit, sessionId } = request.query;
    const hits = await ctx.sessionLog.search(q, {
      ...(typeof limit === 'number' ? { limit } : {}),
      ...(sessionId ? { sessionId } : {}),
    });
    return reply.send({
      success: true,
      data: { query: q, results: hits, total: hits.length },
      meta: meta(request),
    } as ApiResponse);
  });

  app.post('/api/v1/sessions/:id/events', {
    schema: {
      tags: ['Sessions'],
      summary: 'Append an event to a session log',
      params: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
      body: {
        type: 'object',
        required: ['type'],
        properties: {
          type: { type: 'string' },
          data: { type: 'object', additionalProperties: true },
          text: { type: 'string' },
        },
      },
    },
  }, async (request: FastifyRequest<{ Params: { id: string }; Body: EventBody }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const body = request.body;
    if (!body?.type) {
      return reply.status(400).send(fail(request, 'INVALID_INPUT', '"type" is required') as ApiResponse);
    }
    const event = await ctx.sessionLog.append(
      request.params.id,
      body.type,
      body.data ?? {},
      body.text ? { text: body.text } : undefined,
    );
    return reply.status(201).send({ success: true, data: event, meta: meta(request) } as ApiResponse);
  });

  app.get('/api/v1/sessions/:id', {
    schema: {
      tags: ['Sessions'],
      summary: 'Session projection plus recent events',
      params: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
      querystring: { type: 'object', properties: { eventLimit: { type: 'number' } } },
    },
  }, async (request: FastifyRequest<{ Params: { id: string }; Querystring: { eventLimit?: number } }>, reply) => {
    const ctx = getApiContext();
    const id = request.params.id;
    const [projection, events] = await Promise.all([
      ctx.sessionLog.project(id),
      ctx.sessionLog.events(id, { limit: request.query.eventLimit ?? 200 }),
    ]);
    if (!projection) {
      return reply.status(404).send(fail(request, 'SESSION_NOT_FOUND', `No session: ${id}`) as ApiResponse);
    }
    return reply.send({ success: true, data: { projection, events }, meta: meta(request) } as ApiResponse);
  });

  app.get('/api/v1/sessions/:id/events', {
    schema: {
      tags: ['Sessions'],
      summary: 'Session events (oldest first)',
      params: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
      querystring: {
        type: 'object',
        properties: { limit: { type: 'number' }, sinceSeq: { type: 'number' }, types: { type: 'string' } },
      },
    },
  }, async (request: FastifyRequest<{
    Params: { id: string };
    Querystring: { limit?: number; sinceSeq?: number; types?: string };
  }>, reply) => {
    const ctx = getApiContext();
    const types = request.query.types ? request.query.types.split(',').map((t) => t.trim()).filter(Boolean) : undefined;
    const events = await ctx.sessionLog.events(request.params.id, {
      ...(typeof request.query.limit === 'number' ? { limit: request.query.limit } : {}),
      ...(typeof request.query.sinceSeq === 'number' ? { sinceSeq: request.query.sinceSeq } : {}),
      ...(types ? { types } : {}),
    });
    return reply.send({ success: true, data: { events, total: events.length }, meta: meta(request) } as ApiResponse);
  });

  app.patch('/api/v1/sessions/:id/title', {
    schema: {
      tags: ['Sessions'],
      summary: 'Set a session title',
      params: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
      body: { type: 'object', required: ['title'], properties: { title: { type: 'string' } } },
    },
  }, async (request: FastifyRequest<{ Params: { id: string }; Body: TitleBody }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const title = request.body?.title;
    if (!title) {
      return reply.status(400).send(fail(request, 'INVALID_INPUT', '"title" is required') as ApiResponse);
    }
    await ctx.sessionLog.append(request.params.id, 'session:title', { title }, { text: `title: ${title}` });
    return reply.send({ success: true, data: { id: request.params.id, title }, meta: meta(request) } as ApiResponse);
  });

  app.delete('/api/v1/sessions/:id', {
    schema: {
      tags: ['Sessions'],
      summary: 'Delete a session and its log',
      params: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    },
  }, async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const deleted = await ctx.sessionLog.delete(request.params.id);
    if (!deleted) {
      return reply.status(404).send(fail(request, 'SESSION_NOT_FOUND', `No session: ${request.params.id}`) as ApiResponse);
    }
    return reply.send({ success: true, data: { id: request.params.id, deleted: true }, meta: meta(request) } as ApiResponse);
  });
}
