// =============================================================================
// Optimus 3.0 REST API — Scheduled Agent Jobs
// =============================================================================
//
//   GET    /api/v1/jobs              — list scheduled jobs
//   POST   /api/v1/jobs              — create a job (cron or interval)
//   GET    /api/v1/jobs/history      — recent run history
//   GET    /api/v1/jobs/:id          — fetch a job
//   PATCH  /api/v1/jobs/:id          — update a job
//   DELETE /api/v1/jobs/:id          — delete a job
//   POST   /api/v1/jobs/:id/run      — run a job now
//   POST   /api/v1/jobs/:id/enable   — enable a job
//   POST   /api/v1/jobs/:id/disable  — disable a job
// =============================================================================

import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { getApiContext } from '../lib/state.js';
import type { ApiResponse } from '../types/api.js';
import type { JobSchedule } from '@optimus/orchestrator';

interface JobBody {
  name: string;
  prompt: string;
  schedule: JobSchedule;
  model?: string;
  enabled?: boolean;
  maxRuns?: number;
}

const scheduleSchema = {
  type: 'object',
  required: ['type'],
  properties: {
    type: { type: 'string', enum: ['interval', 'cron'] },
    everyMs: { type: 'number', description: 'Interval in ms (type=interval, min 1000)' },
    expression: { type: 'string', description: '5-field cron expression (type=cron)' },
  },
} as const;

export function registerJobRoutes(app: FastifyInstance): void {

  app.get('/api/v1/jobs', {
    schema: { tags: ['Jobs'], summary: 'List scheduled agent jobs' },
  }, async (request, reply) => {
    const ctx = getApiContext();
    const jobs = ctx.scheduler.list();
    return reply.send({
      success: true,
      data: { jobs, total: jobs.length },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
    } as ApiResponse);
  });

  app.post('/api/v1/jobs', {
    schema: {
      tags: ['Jobs'],
      summary: 'Create a scheduled agent job',
      body: {
        type: 'object',
        required: ['name', 'prompt', 'schedule'],
        properties: {
          name: { type: 'string' },
          prompt: { type: 'string' },
          schedule: scheduleSchema,
          model: { type: 'string' },
          enabled: { type: 'boolean' },
          maxRuns: { type: 'number' },
        },
      },
    },
  }, async (request: FastifyRequest<{ Body: JobBody }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const body = request.body;
    const invalid = validateSchedule(body?.schedule);
    if (!body?.name || !body?.prompt) {
      return reply.status(400).send(fail(request, 'INVALID_INPUT', '"name" and "prompt" are required') as ApiResponse);
    }
    if (invalid) return reply.status(400).send(fail(request, 'INVALID_SCHEDULE', invalid) as ApiResponse);

    try {
      const job = ctx.scheduler.add({
        name: body.name,
        prompt: body.prompt,
        schedule: body.schedule,
        model: body.model,
        enabled: body.enabled,
        maxRuns: body.maxRuns,
      });
      return reply.status(201).send({
        success: true, data: job,
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
      } as ApiResponse);
    } catch (err: unknown) {
      return reply.status(400).send(fail(request, 'INVALID_SCHEDULE', err instanceof Error ? err.message : 'Invalid schedule') as ApiResponse);
    }
  });

  app.get('/api/v1/jobs/history', {
    schema: {
      tags: ['Jobs'], summary: 'Recent job run history',
      querystring: { type: 'object', properties: { jobId: { type: 'string' } } },
    },
  }, async (request: FastifyRequest<{ Querystring: { jobId?: string } }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const history = ctx.scheduler.historyFor(request.query.jobId);
    return reply.send({
      success: true, data: { history, total: history.length },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
    } as ApiResponse);
  });

  app.get('/api/v1/jobs/:id', {
    schema: {
      tags: ['Jobs'], summary: 'Fetch a scheduled job',
      params: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    },
  }, async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const job = ctx.scheduler.get(request.params.id);
    if (!job) return reply.status(404).send(fail(request, 'JOB_NOT_FOUND', `No job: ${request.params.id}`) as ApiResponse);
    return reply.send({
      success: true, data: job,
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
    } as ApiResponse);
  });

  app.patch('/api/v1/jobs/:id', {
    schema: {
      tags: ['Jobs'], summary: 'Update a scheduled job',
      params: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
      body: { type: 'object', properties: { name: { type: 'string' }, prompt: { type: 'string' }, schedule: scheduleSchema, model: { type: 'string' }, enabled: { type: 'boolean' }, maxRuns: { type: 'number' } } },
    },
  }, async (request: FastifyRequest<{ Params: { id: string }; Body: Partial<JobBody> }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const invalid = validateSchedule(request.body?.schedule);
    if (invalid) return reply.status(400).send(fail(request, 'INVALID_SCHEDULE', invalid) as ApiResponse);
    try {
      const job = ctx.scheduler.update(request.params.id, request.body ?? {});
      if (!job) return reply.status(404).send(fail(request, 'JOB_NOT_FOUND', `No job: ${request.params.id}`) as ApiResponse);
      return reply.send({
        success: true, data: job,
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
      } as ApiResponse);
    } catch (err: unknown) {
      return reply.status(400).send(fail(request, 'INVALID_SCHEDULE', err instanceof Error ? err.message : 'Invalid schedule') as ApiResponse);
    }
  });

  app.delete('/api/v1/jobs/:id', {
    schema: {
      tags: ['Jobs'], summary: 'Delete a scheduled job',
      params: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    },
  }, async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    if (!ctx.scheduler.remove(request.params.id)) {
      return reply.status(404).send(fail(request, 'JOB_NOT_FOUND', `No job: ${request.params.id}`) as ApiResponse);
    }
    return reply.send({
      success: true, data: { id: request.params.id, deleted: true },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
    } as ApiResponse);
  });

  app.post('/api/v1/jobs/:id/run', {
    schema: {
      tags: ['Jobs'], summary: 'Run a scheduled job immediately',
      params: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    },
  }, async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    if (!ctx.scheduler.get(request.params.id)) {
      return reply.status(404).send(fail(request, 'JOB_NOT_FOUND', `No job: ${request.params.id}`) as ApiResponse);
    }
    const result = await ctx.scheduler.runJob(request.params.id);
    return reply.send({
      success: true, data: result,
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
    } as ApiResponse);
  });

  for (const [action, enabled] of [['enable', true], ['disable', false]] as const) {
    app.post(`/api/v1/jobs/:id/${action}`, {
      schema: {
        tags: ['Jobs'], summary: `${action === 'enable' ? 'Enable' : 'Disable'} a scheduled job`,
        params: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
      },
    }, async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
      const ctx = getApiContext();
      const job = ctx.scheduler.setEnabled(request.params.id, enabled);
      if (!job) return reply.status(404).send(fail(request, 'JOB_NOT_FOUND', `No job: ${request.params.id}`) as ApiResponse);
      return reply.send({
        success: true, data: job,
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
      } as ApiResponse);
    });
  }
}

function validateSchedule(schedule: unknown): string | null {
  if (!schedule || typeof schedule !== 'object') return '"schedule" is required';
  const s = schedule as Partial<JobSchedule> & { type?: string };
  if (s.type === 'interval') {
    if (typeof s.everyMs !== 'number' || s.everyMs < 1000) return 'interval schedules require everyMs >= 1000';
    return null;
  }
  if (s.type === 'cron') {
    if (typeof s.expression !== 'string' || s.expression.trim().split(/\s+/).length !== 5) {
      return 'cron schedules require a 5-field expression';
    }
    return null;
  }
  return 'schedule.type must be "interval" or "cron"';
}

function fail(request: FastifyRequest, code: string, message: string): ApiResponse {
  return {
    success: false,
    error: { code, message },
    meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
  };
}
