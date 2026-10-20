// =============================================================================
// Optimus 3.0 REST API — Workflows
// =============================================================================
//
//   GET    /api/v1/workflows               — durable definitions + recent runs
//   PUT    /api/v1/workflows/:id           — create/update a definition
//   DELETE /api/v1/workflows/:id           — delete a definition
//   POST   /api/v1/workflows/validate      — real validation + execution plan
//   POST   /api/v1/workflows/run           — start a run (background, pollable)
//   GET    /api/v1/workflows/runs          — list runs
//   GET    /api/v1/workflows/runs/:runId   — one run's live state
//   POST   /api/v1/workflows/runs/:runId/cancel
//   GET    /api/v1/workflows/:id/export    — the DAG JSON
// =============================================================================

import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { getApiContext } from '../lib/state.js';
import { stepsToDag, validateWorkflow, type WorkflowDefinition } from '../lib/workflow-model.js';
import type { ApiResponse } from '../types/api.js';

function envelope<T>(data: T, requestId: string): ApiResponse<T> {
  return {
    success: true,
    data,
    meta: { timestamp: new Date().toISOString(), requestId, version: '3.0.0' },
  };
}

function problem(reply: FastifyReply, requestId: string, code: string, message: string, status = 400) {
  return reply.status(status).send({
    success: false,
    error: { code, message },
    meta: { timestamp: new Date().toISOString(), requestId, version: '3.0.0' },
  } as ApiResponse);
}

function normalise(body: unknown, fallbackId: string): WorkflowDefinition | null {
  if (!body || typeof body !== 'object') return null;
  const candidate = body as Partial<WorkflowDefinition>;
  if (!Array.isArray(candidate.steps)) return null;
  return {
    id: candidate.id || fallbackId,
    name: candidate.name ?? 'Untitled workflow',
    description: candidate.description ?? '',
    status: candidate.status ?? 'idle',
    lastRun: candidate.lastRun ?? 'Never',
    trigger: candidate.trigger ?? 'Manual',
    steps: candidate.steps,
  };
}

export function registerWorkflowRoutes(app: FastifyInstance): void {
  app.get('/api/v1/workflows', {
    schema: { tags: ['Workflows'], summary: 'List workflow definitions and recent runs' },
  }, async (request, reply) => {
    const ctx = getApiContext();
    return reply.send(envelope({ workflows: ctx.workflows.list(), runs: ctx.workflowRunner.listRuns().slice(0, 25) }, request.id as string));
  });

  app.put('/api/v1/workflows/:id', {
    schema: {
      tags: ['Workflows'], summary: 'Create or update a workflow definition',
      params: { type: 'object', properties: { id: { type: 'string' } } },
    },
  }, async (request: FastifyRequest<{ Params: { id: string }; Body: unknown }>, reply) => {
    const ctx = getApiContext();
    const definition = normalise(request.body, request.params.id);
    if (!definition) return problem(reply, request.id as string, 'INVALID_WORKFLOW', 'A workflow requires a "steps" array');
    definition.id = request.params.id;
    const validation = validateWorkflow(definition);
    if (!validation.valid) {
      return reply.status(422).send({
        success: false,
        error: { code: 'WORKFLOW_INVALID', message: validation.errors.join('; '), details: { errors: validation.errors, warnings: validation.warnings } },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
      } as ApiResponse);
    }
    ctx.workflows.upsert(definition);
    return reply.send(envelope({ definition, validation }, request.id as string));
  });

  app.delete('/api/v1/workflows/:id', {
    schema: { tags: ['Workflows'], summary: 'Delete a workflow definition', params: { type: 'object', properties: { id: { type: 'string' } } } },
  }, async (request: FastifyRequest<{ Params: { id: string } }>, reply) => {
    const ctx = getApiContext();
    const removed = ctx.workflows.remove(request.params.id);
    if (!removed) return problem(reply, request.id as string, 'WORKFLOW_NOT_FOUND', `No workflow "${request.params.id}"`, 404);
    return reply.send(envelope({ removed: true, id: request.params.id }, request.id as string));
  });

  app.post('/api/v1/workflows/validate', {
    schema: { tags: ['Workflows'], summary: 'Validate a workflow and build its execution plan' },
  }, async (request: FastifyRequest<{ Body: unknown }>, reply) => {
    const definition = normalise(request.body, 'draft');
    if (!definition) return problem(reply, request.id as string, 'INVALID_WORKFLOW', 'A workflow requires a "steps" array');
    return reply.send(envelope(validateWorkflow(definition), request.id as string));
  });

  app.post('/api/v1/workflows/run', {
    schema: {
      tags: ['Workflows'], summary: 'Start a workflow run (background; poll runs/:runId)',
      body: {
        type: 'object',
        properties: { id: { type: 'string' }, definition: { type: 'object' } },
      },
    },
  }, async (request: FastifyRequest<{ Body: { id?: string; definition?: unknown } }>, reply) => {
    const ctx = getApiContext();
    const body = request.body ?? {};

    const definition = body.definition
      ? normalise(body.definition, body.id ?? `run-draft`)
      : body.id
        ? ctx.workflows.get(body.id)
        : undefined;

    if (!definition) return problem(reply, request.id as string, 'WORKFLOW_NOT_FOUND', 'Provide a "definition" or a known workflow "id"', 404);

    const validation = validateWorkflow(definition);
    if (!validation.valid) {
      return reply.status(422).send({
        success: false,
        error: { code: 'WORKFLOW_INVALID', message: validation.errors.join('; '), details: { errors: validation.errors } },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '3.0.0' },
      } as ApiResponse);
    }

    const runId = `run-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    // Persist the latest definition, then run in the background so the request
    // returns immediately (the UI polls for live node status).
    if (ctx.workflows.get(definition.id)) ctx.workflows.upsert(definition);
    void ctx.workflowRunner.run(definition, runId).then((state) => {
      const stored = ctx.workflows.get(definition.id);
      if (stored) ctx.workflows.upsert({ ...stored, lastRun: state.completedAt ?? new Date().toISOString() });
    });

    return reply.send(envelope({ runId, status: 'running', plan: validation.plan }, request.id as string));
  });

  app.get('/api/v1/workflows/runs', {
    schema: { tags: ['Workflows'], summary: 'List workflow runs' },
  }, async (request, reply) => {
    const ctx = getApiContext();
    return reply.send(envelope({ runs: ctx.workflowRunner.listRuns() }, request.id as string));
  });

  app.get('/api/v1/workflows/runs/:runId', {
    schema: { tags: ['Workflows'], summary: 'Get a run\'s live state', params: { type: 'object', properties: { runId: { type: 'string' } } } },
  }, async (request: FastifyRequest<{ Params: { runId: string } }>, reply) => {
    const ctx = getApiContext();
    const state = ctx.workflowRunner.getRun(request.params.runId);
    if (!state) return problem(reply, request.id as string, 'RUN_NOT_FOUND', `No run "${request.params.runId}"`, 404);
    return reply.send(envelope(state, request.id as string));
  });

  app.post('/api/v1/workflows/runs/:runId/cancel', {
    schema: { tags: ['Workflows'], summary: 'Cancel a running workflow', params: { type: 'object', properties: { runId: { type: 'string' } } } },
  }, async (request: FastifyRequest<{ Params: { runId: string } }>, reply) => {
    const ctx = getApiContext();
    const cancelled = ctx.workflowRunner.cancel(request.params.runId);
    if (!cancelled) return problem(reply, request.id as string, 'RUN_NOT_FOUND', `No run "${request.params.runId}"`, 404);
    return reply.send(envelope({ cancelled: true, runId: request.params.runId }, request.id as string));
  });

  app.get('/api/v1/workflows/:id/export', {
    schema: { tags: ['Workflows'], summary: 'Export a workflow as a DAG definition', params: { type: 'object', properties: { id: { type: 'string' } } } },
  }, async (request: FastifyRequest<{ Params: { id: string } }>, reply) => {
    const ctx = getApiContext();
    const definition = ctx.workflows.get(request.params.id);
    if (!definition) return problem(reply, request.id as string, 'WORKFLOW_NOT_FOUND', `No workflow "${request.params.id}"`, 404);
    return reply.send(envelope({ definition, dag: stepsToDag(definition) }, request.id as string));
  });
}
